---
title: 임계 구역과 세마포어 (POSIX Unnamed & Named Semaphores)
description: 배타적 자원과 chaincritical.c 인터리빙, 임계 구역 4영역·3대 조건과 기본 가정, 세마포어 wait(P)/signal(V) 원자 연산과 4가지 동기화 패턴, _POSIX_SEMAPHORES, Unnamed Semaphore(sem_init·sem_getvalue TOCTOU) vs Named Semaphore(sem_open·O_CREAT·sem_unlink·chainnamed)
course: US6B
theme: 08-threads-and-synchronization
order: 14
tags: [Synchronization, Critical-Section, Semaphore, POSIX-SEM, sem_init, sem_open, sem_getvalue, Deadlock]
---

# 임계 구역과 세마포어 (POSIX Unnamed & Named Semaphores)

뮤텍스가 주로 같은 프로세스 안의 스레드 간 **상호 배제(잠금)**에 쓰인다면, **세마포어(Semaphore)**는 상호 배제뿐 아니라 **실행 순서 제어**, **제한된 개수의 자원 카운팅**, 그리고 **메모리를 공유하지 않는 무관한 프로세스 간 동기화**까지 다루는 범용 동기화 메커니즘이다. 임계 구역의 3대 조건부터 POSIX Unnamed·Named 세마포어의 차이까지 정리해 보았다.

---

## 1. 배타적 자원, `chaincritical.c`와 임계 구역 3대 조건

한 번에 하나의 프로세스만 접근해야 하는 공유 장치나 자원을 **배타적 자원(Exclusive Resource)**이라 한다. **`chaincritical.c`** 예제는 `fork()` 체인으로 $n$개 프로세스를 만들고 각 프로세스가 `fputc()`로 한 글자씩 `stderr`에 출력하며 글자마다 `delay`만큼 지연 루프를 돈다.
- `chaincritical 2 100` (작은 지연): 문맥 전환이 덜 끼어들어 줄이 정상 출력된다.
- `chaincritical 2 100000` (큰 지연): 출력 도중에 문맥 전환이 발생해 `i:1i:2 prproceocessss ID:...`처럼 두 프로세스의 문자가 뒤섞인다.

동기화 코드는 **① Entry Section(진입 요청) → ② Critical Section(공유 자원 접근) → ③ Exit Section(권한 반환) → ④ Remainder Section(나머지 코드)** 4부분으로 나뉘며, 올바른 해법은 아래 기본 가정과 3대 조건을 충족해야 한다.
- **기본 가정**: 각 프로세스는 `0`보다 큰 속도로 실행되며, $N$개 프로세스 간 상대적 실행 속도에 대해서는 어떤 가정도 하지 않는다.

| 조건 | 의미 |
|---|---|
| **1. 상호 배제 (Mutual Exclusion)** | 한 흐름이 임계 구역에 있으면 다른 어떤 흐름도 진입할 수 없다. |
| **2. 진행 (Progress)** | 임계 구역이 비어 있을 때 진입을 원하는(Remainder에 있지 않은) 흐름들만 다음 진입자 결정에 참여하며, 결정이 무기한 연기되지 않는다. |
| **3. 한정 대기 (Bounded Waiting)** | 한 흐름이 진입 요청 후 허가받기 전까지 다른 흐름들이 임계 구역에 들어갈 수 있는 횟수에 유한한 상한이 존재한다(**기아 방지**). |

---

## 2. 세마포어 개념과 4가지 동기화 패턴

**세마포어(Semaphore)**는 커널이 관리하는 **음이 아닌 정수 `S`**와 **대기 큐(`list`)**로 이루어지며, 인터럽트로 쪼개지지 않는(원자적) `wait(S)`(고전 *P*)와 `signal(S)`(고전 *V*) 두 연산으로만 조작된다.

```c
/* wait(S) — P 연산 */
if (sp->value > 0) sp->value--;
else { <현재 흐름을 sp->list에 추가>; <블록>; }

/* signal(S) — V 연산 */
if (sp->list != NULL) <sp->list에서 대기 흐름 1개 깨움>;   /* S는 0 유지 */
else sp->value++;
```

![세마포어 핵심 동기화 패턴](../assets/thread-sync-primitives.svg)

초기값과 `wait`/`signal` 배치에 따라 네 가지 대표 패턴이 나온다.

| 패턴 | 초기값 | 프로세스 1 / 프로세스 2 구조 | 실행 결과 및 의미 |
|---|---|---|---|
| **1. 상호 배제 / 자원 풀** | `S = 1` (이진)<br>`S = N` (카운팅) | 양쪽 모두 `wait(S); CS; signal(S);` | `S=1`: 최대 1개 진입 / `S=8`: 최대 8개 동시 진입 (`S=0`이면 즉시 **데드락**) |
| **2. 선후 순서 강제 (`A → B`)** | `sync = 0` | P1: `A; signal(sync);`<br>P2: `wait(sync); B;` | 스케줄링과 무관하게 **항상 `A` 완료 후 `B` 실행** |
| **3. 두 세마포어 루프 동기화** | `S = 1, Q = 0`<br>*(비교: `1,1` / `0,0`)* | P1: `for(;;) { wait(S); A; signal(Q); }`<br>P2: `for(;;) { wait(Q); B; signal(S); }` | • `S=1, Q=0`: **엄격한 교대 실행 (`A, B, A, B, ...`)**<br>• `S=1, Q=1`: 누가 먼저 시작해도 **1회 이상 못 앞서감** (`A, B, B, A, ...`)<br>• `S=0, Q=0`: 양쪽 첫 `wait`에서 **데드락** |
| **4. 역순 획득 데드락 경고** | `S = 1, Q = 1` | P1: `wait(Q); wait(S); A; ...`<br>P2: `wait(S); wait(Q); B; ...` | P1이 `Q`, P2가 `S`를 잡으면 **타이밍 의존적 상호 데드락** → **일관된 획득 순서** 필수 |

---

## 3. POSIX Unnamed Semaphore (`<semaphore.h>`, `POSIX:SEM`)

시스템이 `<unistd.h>`에 **`_POSIX_SEMAPHORES`**를 정의하면 POSIX 세마포어(`sem_t`)를 사용할 수 있다. `pthread_*`와 달리 전통 UNIX 규약(**성공 `0`, 실패 `-1` + `errno`**; `sem_open`은 실패 시 `SEM_FAILED`)을 따른다.

```c
#include <semaphore.h>

int sem_init(sem_t *sem, int pshared, unsigned int value);   /* pshared==0: 스레드 간 / !=0: 프로세스 간 */
int sem_destroy(sem_t *sem);
int sem_wait(sem_t *sem);                    /* 블록 대기 (EINTR 중단 가능 -> 재시도 루프 필요) */
int sem_trywait(sem_t *sem);                 /* 비블로킹 (0이면 -1, errno == EAGAIN) */
int sem_post(sem_t *sem);                    /* signal(V) — Async-signal-safe (핸들러 내 호출 가능) */
int sem_getvalue(sem_t *restrict sem, int *restrict sval);
```

- **`sem_getvalue()`와 TOCTOU 주의**: Named/Unnamed 세마포어 모두에서 상태를 바꾸지 않고 현재 값을 `*sval`에 읽는다. 다만 반환된 값은 **호출 도중 불특정 시점의 스냅샷**일 뿐 반환 시점의 최신 값을 보장하지 않으므로(그사이 다른 스레드가 값을 바꿀 수 있음) 잠금 판단 용도로 쓰면 안 된다.

```c
/* Unnamed Semaphore로 static 공유 변수 보호 (initshared / getshared / incshared) */
static int shared = 0;
static sem_t sharedsem;

int initshared(int val) {
    if (sem_init(&sharedsem, 0, 1) == -1) return -1;
    shared = val;
    return 0;
}
int incshared(void) {
    while (sem_wait(&sharedsem) == -1)
        if (errno != EINTR) return -1;
    shared++;
    return sem_post(&sharedsem);
}
int getshared(int *sval) {
    while (sem_wait(&sharedsem) == -1)
        if (errno != EINTR) return -1;
    *sval = shared;
    return sem_post(&sharedsem);
}
```

---

## 4. POSIX Named Semaphore (`sem_open`, `sem_close`, `sem_unlink`)

**메모리를 공유하지 않는 무관한 프로세스들**이 이름으로 같은 세마포어를 열어 동기화할 때 사용한다. 일반 파일처럼 UID, GID, 읽기·쓰기 권한(`0644`, 실행 비트는 무의미)을 가지며, **이름이 `/`로 시작**하면(예: `"/mysem"`) 두 프로세스가 같은 세마포어를 가리킨다(POSIX는 `/`로 시작하지 않는 이름의 동작을 규정하지 않는다).

```c
#include <fcntl.h>
#include <semaphore.h>

sem_t *sem_open(const char *name, int oflag, ... /* mode_t mode, unsigned int value */);
int    sem_close(sem_t *sem);        /* 호출 프로세스의 핸들만 닫음 (세마포어 객체 유지) */
int    sem_unlink(const char *name); /* 이름 즉시 제거 (모든 프로세스가 close하면 소멸) */
```

- **`oflag` 조합 규칙**:
  - `oflag == 0`: 기존 세마포어 열기 (인자 2개).
  - `O_CREAT` 단독: 없으면 `mode`/`value`로 생성; **이미 존재하면 `O_CREAT`·`mode`·`value`를 모두 무시**하고 기존 세마포어를 연다.
  - `O_CREAT | O_EXCL`: 이미 존재하면 `SEM_FAILED`(`errno == EEXIST`) 반환.
- **`sem_unlink()`와 영속성·가시성 규칙**:
  - `sem_unlink(name)`은 다른 프로세스가 아직 세마포어를 열어 두고 있더라도 **항상 즉시 반환**하며 이름을 지운다. 이후 같은 이름으로 `sem_open()`을 호출하면 기존 세마포어가 아니라 **새로운 세마포어**가 참조된다.
  - Named Semaphore는 프로그램 종료 후에도 유지되며(재부팅 시 소멸 여부는 구현 의존), POSIX:SEM은 기존 Named Semaphore를 나열하는 표준 명령을 정의하지 않는다. 디렉터리 목록에 보일지 여부도 구현에 맡겨져 있어, **Linux에서는 `/dev/shm/sem.<name>` 아래에 생성되므로 일반 `ls /`에는 나타나지 않는다**(일반 디렉터리에 바로 보이는 [FIFO](../06-special-files-and-ipc/pipes-fifos-and-filters.md)와의 차이).

### Named Semaphore 생성·보호·정리 패턴 (`getnamed`, `chainnamed`, `destroynamed`)

```c
/* getnamed.c: sem_t ** 이중 포인터로 호출자의 sem_t* 핸들을 채움 */
int getnamed(const char *name, sem_t **sem, unsigned int val) {
    while (((*sem = sem_open(name, O_CREAT | O_EXCL, 0644, val)) == SEM_FAILED)
           && (errno == EINTR)) ;
    if (*sem != SEM_FAILED) return 0;
    if (errno != EEXIST)    return -1;
    while (((*sem = sem_open(name, 0)) == SEM_FAILED) && (errno == EINTR)) ;
    return (*sem != SEM_FAILED) ? 0 : -1;
}

/* chainnamed.c 핵심: chaincritical.c의 fputc 루프를 세마포어로 보호 */
while (sem_wait(semlockp) == -1)
    if (errno != EINTR) { perror("sem_wait"); return 1; }
for (char *c = buf; *c != '\0'; c++) {
    fputc(*c, stderr);
    for (int j = 0; j < delay; j++) ;   /* 큰 delay에도 다른 프로세스 출력이 섞이지 않음 */
}
if (sem_post(semlockp) == -1) { perror("sem_post"); return 1; }

/* destroynamed.c: sem_close가 실패해도 sem_unlink를 반드시 시도 */
int destroynamed(const char *name, sem_t *sem) {
    int err = 0;
    if (sem_close(sem) == -1) err = errno;
    if ((sem_unlink(name) != -1) && !err) return 0;
    if (err) errno = err;   /* 최초 오류 보존 */
    return -1;
}
```

---

### 관련 문서
- 이전: [뮤텍스, 조건 변수와 스레드 동기화](./mutexes-and-condition-variables.md)
- 다음: [리눅스 C 개발 환경 구축과 분할 컴파일 실습 (HW1, EX)](../99-labs-and-assignments/linux-c-setup-and-compilation.md)
- FIFO와 영속성·네임스페이스 비교: [UNIX 특수 파일: Pipe와 FIFO(Named Pipe)](../06-special-files-and-ipc/pipes-fifos-and-filters.md)

[← 이전: 뮤텍스와 조건 변수](./mutexes-and-condition-variables.md) · [US6B 목차](../README.md) · [다음: 실습 및 과제 (HW1, EX) →](../99-labs-and-assignments/linux-c-setup-and-compilation.md)
