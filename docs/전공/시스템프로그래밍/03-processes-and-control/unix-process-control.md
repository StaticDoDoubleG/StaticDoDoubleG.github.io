---
title: UNIX 프로세스 제어: fork, wait, exec
description: PCB(프로세스 디스크립터), 9단계 문맥 전환, 5상태 프로세스 전이 모델, Real/Effective UID·GID, ps 필드, fork와 COW·badprocessID.c 함정·Chain/Fan/2^(n-1) 폭증, wait/waitpid(6종 매크로·WNOHANG·r_wait), exec 6종 호출 계층과 execcmd 와일드카드, atexit, setsid/runback 백그라운드·데몬과 FD 상속
course: US6B
theme: 03-processes-and-control
order: 6
tags: [UNIX, Process-Control, PCB, Context-Switch, Process-States, fork, wait, waitpid, exec, setsid]
---

# UNIX 프로세스 제어: `fork`, `wait`, `exec`

UNIX에서 새 프로그램을 띄우는 방식을 처음 보면 조금 낯설다. "새 프로그램 실행" 같은 함수 하나면 될 것 같은데, 굳이 현재 프로세스를 똑같이 복제하는 **`fork`**, 자식 종료를 기다리고 뒷정리하는 **`wait`**, 프로세스 안의 실행 이미지만 다른 프로그램으로 갈아 끼우는 **`exec`** 세 가지로 쪼개 놓았기 때문이다. 하지만 셸이 명령어를 실행하는 흐름으로 연결해서 보면 이 분리 덕분에 리다이렉션이나 파이프 설정을 얼마나 유연하게 끼워 넣을 수 있는지 납득이 간다. 세 함수의 동작과 자주 걸리는 함정들을 한데 정리해 보았다.

![Shell fork/exec/wait 흐름과 Chain/Fan 생성 토폴로지](../assets/fork-exec-wait-flow.svg)

---

## 1. PCB, 프로세스 5상태 모델과 문맥 전환

### 1.1 커널이 프로세스를 기억하는 방식: PCB와 `ps`
운영체제는 각 프로세스의 메타데이터와 실행 문맥(**Process Context**: 레지스터, PC, 스택 포인터, 주소 공간, 열린 파일 등)을 커널 안의 **Process Control Block(PCB, 또는 Process Descriptor)**에 담아 관리한다. 부팅 시 커널이 띄우는 `init`(PID 1)을 뿌리로 모든 프로세스가 트리 계층을 이룬다.

터미널에서 `ps -f`(전체 포맷)나 `ps -l`(긴 포맷)을 쳐 보면 PCB 속 핵심 정보들이 고스란히 드러난다.

| 컬럼 | 표시 옵션 | 의미 |
|---|---|---|
| `UID`, `PID`, `PPID` | `-f`, `-l` | 소유자 ID, 프로세스 ID, 부모 프로세스 ID |
| `F`, `S` | `-l` | 프로세스 플래그(`F`), 상태 문자(`S`: `R` 실행/준비, `S` 대기, `Z` 좀비, `T` 중단 등) |
| `C`, `PRI`, `NI` | `-f`(`C`), `-l` | CPU 사용률(`C`), 스케줄링 우선순위(`PRI`), Nice 값(`NI`) |
| `ADDR`, `SZ`, `WCHAN` | `-l` | 메모리 주소, 프로세스 이미지 크기, 대기 중인 커널 이벤트 |
| `TTY`, `TIME`, `CMD` | 기본 / `-f` | 제어 터미널, 누적 CPU 시간, 실행 명령 (`-f`는 인자까지 표시) |

### 1.2 Real vs Effective UID/GID

```c
#include <unistd.h>

pid_t getpid(void);    /* 현재 프로세스 ID (POSIX에서 pid_t는 부호 있는 정수) */
pid_t getppid(void);   /* 부모 프로세스 ID */
uid_t getuid(void);    /* Real User ID (프로세스를 실행한 실제 사용자) */
uid_t geteuid(void);   /* Effective User ID (커널이 권한 검사에 실제로 쓰는 ID) */
gid_t getgid(void);    /* Real Group ID */
gid_t getegid(void);   /* Effective Group ID */
```

평소에는 Real ID와 Effective ID가 똑같다. 그런데 `passwd`처럼 `setuid` 비트가 켜진 바이너리를 실행하면 Effective UID만 파일 소유자(`root`)로 잠시 올라가서, 일반 사용자도 자기 비밀번호 파일 수정 같은 제한된 특권 작업을 할 수 있게 된다.

### 1.3 프로세스 5상태 전이와 9단계 문맥 전환

```text
  [new] ──(Process created)──► [ready] ◄──(Quantum expired)── [running] ──(Termination)──► [done]
                                  ▲      ──(Selected to run)──►   │
                                  │                               │ (I/O request / wait)
                                  └──────(I/O complete)─────── [blocked]
```

**문맥 전환(Context Switch)**은 CPU 제어권을 한 프로세스에서 다른 프로세스로 옮겨 타는 절차로, 다음 9단계를 거친다.

1. CPU가 인터럽트(타이머 만료, I/O 완료, 시스템 콜)를 감지한다.
2. 현재 상태를 보존하고 커널 모드의 인터럽트 핸들러로 진입한다.
3. **중첩을 막기 위해 인터럽트 핸들러가 인터럽트를 잠시 비활성화(Disable)할 수 있다.**
4. 중단된 프로세스의 실행 문맥을 PCB에 저장한다.
5. 인터럽트 원인을 처리한다.
6. 스케줄러가 다음 실행할 프로세스를 고른다.
7. 선택된 프로세스의 문맥을 PCB에서 복원한다.
8. **인터럽트 핸들러가 인터럽트를 다시 활성화(Re-enable)한다.**
9. 사용자 모드로 돌아가 선택된 프로세스를 이어서 실행한다.

---

## 2. `fork()`의 묘한 반환값과 `badprocessID.c` 함정

`fork()`는 처음 코드를 읽을 때 머리가 잠시 멍해지는 함수다. **분명 한 번 호출했는데 부모와 자식 양쪽에서 서로 다른 값으로 두 번 반환**되기 때문이다. (참고로 시분할 시스템에서 프로세스를 여러 개 띄우면 독립 스케줄링 단위가 늘어나 CPU 점유 비중이 커지기도 한다. 별도 IPC 없이 부모 데이터를 바로 물려받는 건 장점인데, 복제만으로는 똑같은 코드만 돌리게 되므로 결국 뒤의 `exec()`가 필요해진다.)

| `fork()` 반환값 | 의미 |
|---|---|
| `-1` | 프로세스 생성 실패 (`errno` 설정) |
| `0` | **자식 프로세스** |
| 양수(`> 0`) | **부모 프로세스** (값은 새로 태어난 **자식의 PID**) |

### 2.1 `fork()` 전에 `getpid()`를 담아 두면 생기는 일 (`badprocessID.c`)

```c
/* badprocessID.c: fork() 전에 getpid()를 저장해 생기는 버그 */
pid_t mypid = getpid();      /* 부모 PID(예: 3110)를 미리 저장 */
pid_t childpid = fork();     /* 자식(3111)은 mypid=3110을 그대로 복사받음 */

if (childpid == 0)
    printf("child:  getpid()=%ld, mypid=%ld\n", (long)getpid(), (long)mypid);
    /* 출력: getpid()=3111, mypid=3110 (불일치) */
```

변수 이름만 `mypid`라고 지어 뒀다가 자식 프로세스에서 부모 PID를 찍고 당황하는 전형적인 실수다. `fork()`는 지역 변수 값까지 그대로 복제해 버리므로, 자식의 PID가 필요하면 반드시 `fork()` **이후에** `getpid()`를 불러야 한다.

### 2.2 `fork()`가 물려주는 것 vs 새로 초기화하는 것

| 자식이 상속받는 속성 | 자식에게 새로 부여되거나 상속되지 않는 속성 |
|---|---|
| 가상 주소 공간 내용 (Text, Data, BSS, Heap, Stack — Copy-on-Write) | 고유한 **PID** 및 새로운 **PPID** |
| 현재 작업 디렉터리(`cwd`), `umask`, 환경 변수(`environ`) | 누적 CPU 사용 시간 (`0`으로 초기화) |
| **열린 파일 디스크립터 테이블** (시스템 파일 테이블 엔트리 공유) | 부모가 보유한 파일 잠금(File Lock) |
| 시그널 핸들러 설정 및 시그널 마스크 | 대기 중 시그널(Pending Signals)과 `alarm()` 타이머 |

---

## 3. 반복문 안의 `fork()`: Chain, Fan, 그리고 $2^{n-1}$ 폭증

반복문 안에서 `fork()`를 돌릴 때는 **부모가 루프를 계속 돌지, 자식이 계속 돌지**를 `break`로 명확히 갈라 줘야 한다.

```c
/* 1. Process Chain (simplechain.c): P0 -> P1 -> P2 -> P3 (부모 탈출, 자식 계속) */
for (int i = 1; i < n; i++) {
    if ((childpid = fork()) != 0)   /* 부모(또는 오류)가 break */
        break;
}

/* 2. Process Fan (simplefan.c): P0 -> {C1, C2, C3} (자식 탈출/작업, 부모 계속) */
for (int i = 1; i < n; i++) {
    if ((childpid = fork()) <= 0)   /* 자식(0) 또는 오류(-1)가 break */
        break;
}
```

- **조건식 오타로 인한 프로세스 폭증**: `simplefan.c`에서 `<= 0` 대신 실수로 **`== -1`**을 적으면 부모와 자식이 둘 다 다음 반복으로 들어간다. `for (i = 1; i < n; i++)`는 $n - 1$번 도므로 총 **$2^{n-1}$개**의 프로세스가 생성된다(`n = 4`면 8개, `i = 0; i < n`이면 $2^n$개). `n`을 크게 넣어 테스트할 때는 조건식을 먼저 확인해야 한다.
- **순차 실행 착각**: Fan 루프 *안에서* `wait()`를 부르면 첫 자식이 끝나야 두 번째 자식이 태어나므로, 동시 실행이 아니라 그냥 순서대로 돌린 셈이 된다. 모든 자식을 먼저 `fork()`해 띄워 놓은 뒤 별도 루프에서 `wait()`해야 비로소 병렬로 굴러간다.
- **프로세스 트리 눈으로 확인하기**: 생성된 부모-자식 관계를 `ps -f`로 직접 구경하고 싶을 때는 자식 종료 직전에 잠깐 `sleep(30);`을 넣어 수명을 늘려 볼 수 있다. (물론 실제 동기화 용도로 `sleep()`을 쓰면 안 된다.)

---

## 4. `wait()`, `waitpid()`, 상태 매크로 6종과 좀비 방지

자식이 다 끝났는지 기다리고 종료 상태를 회수하는 일이 `wait()`/`waitpid()`의 몫이다.

```c
#include <errno.h>
#include <sys/wait.h>

pid_t wait(int *stat_loc);
pid_t waitpid(pid_t pid, int *stat_loc, int options);

/* EINTR 시 자동 재시도하는 재시작 래퍼 r_wait() */
pid_t r_wait(int *stat_loc) {
    pid_t retval;
    while (((retval = wait(stat_loc)) == -1) && (errno == EINTR)) ;
    return retval;
}
/* 모든 자식 수거 관용구: while (r_wait(NULL) > 0) ; */
```

- **`waitpid(pid, &status, options)`의 유연함**: 특정 자식(`pid > 0`), 같은 프로세스 그룹(`pid == 0`), 지정 그룹(`pid < -1`), 임의 자식(`pid == -1`)을 골라 기다릴 수 있다. `options`에 **`WNOHANG`**을 넘기면 자식이 아직 안 끝났을 때 블록되지 않고 즉시 **`0`**을 반환한다(오류는 `-1`). `WUNTRACED`를 추가하면 시그널로 일시 중단(Stopped)된 자식도 감지한다.

| 매크로 | 의미 |
|---|---|
| `WIFEXITED(status)` / `WEXITSTATUS(status)` | 정상 종료 여부 / 하위 8비트 종료 코드 추출 |
| `WIFSIGNALED(status)` / `WTERMSIG(status)` | 미처리 시그널로 비정상 종료 여부 / 종료 유발 시그널 번호 |
| `WIFSTOPPED(status)` / `WSTOPSIG(status)` | 시그널로 일시 중단(Stopped) 여부 / 중단 유발 시그널 번호 |

- **좀비(Zombie, `Z`)**: 자식은 이미 죽었는데 부모가 `wait()`로 뒷정리를 안 해서 커널 테이블에 PID와 종료 코드만 둥둥 떠 있는 상태다. 서버 프로세스가 자식을 계속 낳고 `wait()`를 빼먹으면 좀비가 쌓여 새 프로세스를 못 만드는 지경에 이른다.
- **고아(Orphan)**: 부모가 먼저 죽어 혼자 남은 자식이다. 이건 다행히 커널이 `init`/`systemd`에게 입양시켜 종료 시 알아서 수거해 준다.

---

## 5. `exec` 계열 6종, 왜 이렇게 많을까?

`exec` 계열 함수는 PID와 열린 FD(`FD_CLOEXEC` 제외)는 그대로 둔 채 **현재 프로세스의 메모리 이미지만 다른 실행 파일로 통째로 갈아 끼운다**. 성공하면 원래 코드는 이미 사라지고 없으므로 **절대 반환하지 않는다**. (반환됐다는 건 무조건 `exec`이 실패했다는 뜻이다.)

```c
#include <unistd.h>

int execl (const char *path, const char *arg0, ..., (char *)0);
int execle(const char *path, const char *arg0, ..., (char *)0, char *const envp[]);
int execlp(const char *file, const char *arg0, ..., (char *)0);
int execv (const char *path, char *const argv[]);
int execve(const char *path, char *const argv[], char *const envp[]); /* 원시 커널 시스템 콜 */
int execvp(const char *file, char *const argv[]);
```

이름이 6개나 돼서 처음엔 헷갈리지만, 결국 커널 시스템 콜은 **`execve` 하나**뿐이고 나머지 5개는 편의를 위해 감싸 둔 래퍼다(`execl → execv → execve`, `execle → execve`, `execlp → execvp → execve`).

- **접미사 조합만 외우면 끝**: `l`(가변 인자 목록, 끝은 `(char *)NULL`), `v`(포인터 배열 `argv[]`), `p`(`PATH` 검색), `e`(환경 배열 `envp[]` 직접 지정 — 나머지는 부모 환경 그대로 상속).
- 인자 개수가 코딩할 때 이미 정해져 있으면 `execl`/`execlp`가 간편하고, 실행 중에 인자 배열을 동적으로 조립해야 한다면 `execv`/`execvp`를 고르면 된다.

```c
/* execle 환경 지정 예시 */
char *env[] = { "USER=user1", "PATH=/usr/bin:/bin:/opt/bin", (char *)0 };
execle("/bin/ls", "ls", "-l", (char *)0, env);

/* execcmd.c: 명령행 인자로 받은 임의 명령 실행 */
execvp(argv[1], &argv[1]);
perror("execvp");
_exit(127);
```

> **잠깐 생각해 볼 문제 (`execcmd ls -l *.c`)**: 이 명령을 쳤을 때 `execcmd`가 전달받는 `argv` 배열의 크기는 얼마일까?  
> `*.c`는 `execcmd`가 푸는 게 아니라 **셸이 `execcmd`를 띄우기 전에 이미 현재 디렉터리의 모든 `.c` 파일 이름으로 확장**해서 넘긴다. 따라서 `.c` 파일이 $k$개라면 `argc = 3 + k`이고, 끝의 `NULL`까지 포함해 `argv` 배열 크기는 `4 + k`가 된다.

---

## 6. `atexit`, 셸 실행 흐름, 그리고 `setsid()`로 데몬 만들기

### 6.1 `atexit()`을 이용한 임시 파일 정리
POSIX는 최소 **32개** 이상의 `atexit()` 종료 핸들러 등록을 보장하며, `exit()` 또는 `main()` 반환 시 등록의 역순으로 실행된다.
```c
static void clean_up(void) { remove("temp.dat"); }
/* main 내부: atexit(clean_up); */
```

### 6.2 셸이 명령어를 돌리는 4단계와 `setsid()`
우리가 터미널에 `ls -l > out.txt`를 치면 셸은 매번 다음 4단계를 밟는다.
1. 부모 셸이 **`fork()`**로 자식을 만든다.
2. 자식이 필요하면 `open()` + `dup2()`로 입출력을 리다이렉션한다.
3. 자식이 **`execvp()`**로 `ls` 프로그램 이미지를 덮어씌운다.
4. 포그라운드면 부모가 `waitpid()`로 기다리고, 백그라운드(`ls -l &`)면 안 기다리고 바로 다음 프롬프트를 띄운다.

- **제어 터미널 분리와 `setsid()` (`runback` 예제)**: 백그라운드로 띄운 프로세스도 기본적으로 부모와 같은 세션에 묶여 있다. 자식이 **`setsid()`**를 호출해 새 세션의 리더가 되면 **제어 터미널과 분리**되어 터미널의 `Ctrl+C`(`SIGINT`) 영향을 받지 않고 백그라운드에서 계속 동작하는 **데몬(Daemon)**의 기반이 된다.
- **FD 상속 주의**: `fork()`는 부모의 열린 파일 디스크립터를 그대로 물려준다. 일반 파일을 독립적으로 읽으려면 자식에서 따로 `open()`하거나 `pread()`를 써야 하고, 파이프는 쓰지 않는 끝을 닫아야 읽는 쪽이 제때 EOF를 받는다.

---

### 관련 문서
- 이전: [Program, Process와 Thread](./programs-processes-and-threads.md)
- 다음: [UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)
- `fork` Fan과 `wait` + `pipe` 실전 구현: [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](../99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)

[← 이전: Program, Process와 Thread](./programs-processes-and-threads.md) · [US6B 목차](../README.md) · [다음: UNIX 저수준 I/O →](../04-unix-io/unix-io-and-kernel-tables.md)
