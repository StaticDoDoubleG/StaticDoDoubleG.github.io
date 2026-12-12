---
title: Program, Process와 Thread
description: 정적 실행 파일과 동적 프로세스 인스턴스, 프로그램 이미지 6영역(argc/argv/environ 포함)과 활성화 레코드, Thread 정의와 Process vs Thread 비교, 안전한 시스템 함수 6원칙, strtok vs strtok_r(wordaverage 중첩 예제), 파일 스코프 static 내부 링크, POSIX 환경 변수 18종과 atexit/exit/_exit
course: US6B
theme: 03-processes-and-control
order: 5
tags: [Program, Process, Thread, Memory-Layout, Reentrancy, strtok_r, Static-Linkage, Environment, atexit]
---

# Program, Process와 Thread

운영체제나 시스템 프로그래밍을 공부하다 보면 **Program**, **Process**, **Thread** 세 단어가 번갈아 등장한다. 대충 비슷한 말처럼 넘어가기 쉬운데, 막상 코드를 짜다 보면 이 셋을 흐릿하게 알고 넘어간 대가가 `fork()`나 재진입성(`strtok`), `exit()` vs `_exit()` 같은 곳에서 돌아온다. 각 개념이 무엇을 가리키는지, 그리고 프로세스 하나가 메모리에 어떤 모양으로 올라가는지 정리해 보았다.

---

## 1. Program과 Process, 무엇이 다를까?

- **Program**: 작업을 수행하기 위한 기계어 명령어와 초기 데이터가 디스크에 가만히 저장되어 있는 **정적인 실행 파일**이다. `gcc`로 빌드해 둔 `./app`이나 `/bin/ls`가 바로 프로그램이다.
- **Process**: 운영체제가 그 실행 파일을 메모리에 적재하고 **PID, 가상 주소 공간, PCB, 열린 파일 디스크립터, 실행 상태**를 붙여 실제로 돌리고 있는 **동적인 인스턴스**다.

```text
source.c ──► compiler ──► object (.o) ──► linker ──► executable (Program)
                                                            │
                                                            ▼ (OS 적재 및 자원 할당)
                                                     running Process (PID)
```

터미널을 세 개 열어 놓고 `/bin/ls`를 동시에 띄우면, **디스크의 Program은 하나지만 실행 중인 Process는 세 개**가 된다. 각각 고유한 PID와 독립된 스택·힙을 갖고 따로 움직인다.

---

## 2. 프로세스가 메모리에 올라간 모습: Program Image 6영역

실행 중인 프로세스의 가상 주소 공간(Program Image)을 높은 주소에서 낮은 주소 순으로 펼쳐 보면 크게 **6개 영역**으로 나뉜다.

![프로세스 메모리 6영역과 스택 활성화 레코드](../assets/process-memory-and-overflow.svg)

| 영역 (높은 주소 → 낮은 주소) | 저장 내용 | 수명 및 특징 |
|---|---|---|
| **`argc` / `argv` / `environ`** | 명령행 인자 문자열 배열 및 환경 변수 | 프로세스 전체 · 주소 공간 최상단에 위치 |
| **Stack** | 함수 호출 문맥(활성화 레코드), 매개변수, 자동(지역) 변수 | 함수 호출 진입부터 반환까지 · 높은 주소 → 낮은 주소 성장 |
| **Heap** | 동적 할당 메모리 (`malloc`, `calloc`, `realloc`) | `malloc`부터 `free`(또는 프로세스 종료)까지 · 낮은 주소 → 높은 주소 성장 |
| **Uninitialized Data (BSS)** | 초기화되지 않은 전역·정적(`static`) 변수 | 프로세스 전체 · 실행 시 커널이 `0`으로 초기화 |
| **Initialized Data** | 초기값이 명시된 전역·정적(`static`) 변수 | 프로세스 전체 · 실행 파일에 초기값 저장 |
| **Text (Code)** | 컴파일된 기계어 명령어 | 프로세스 전체 · 읽기 전용(Read-only), 동일 프로그램 프로세스 간 공유 |

함수를 호출할 때마다 스택에 **활성화 레코드(Activation Record / Stack Frame)**가 쌓였다가 반환과 동시에 사라진다. 그래서 함수 안 지역 변수의 주소를 밖으로 돌려주면(Dangling Pointer) 엉뚱한 쓰레기 메모리를 짚게 되고, 지역 배열 경계를 넘겨 쓰면 바로 옆의 제어 정보까지 훼손되는 [Buffer Overflow](../02-os-concurrency-and-safety/error-handling-and-buffer-overflow.md)로 이어진다.

---

## 3. Thread of Execution과 Process vs Thread

- **Thread of Execution**: CPU의 프로그램 카운터(PC)가 따라가는 명령어 주소의 실행 흐름 그 자체다.
- **Thread (형식적 정의)**: *"하나의 프로세스 내에서 실행 흐름(Thread of Execution)을 표현하는 추상 데이터 타입(ADT)"*이다.

운영체제가 문맥 전환(Context Switch)으로 여러 실행 단위에 CPU를 교대 배분하면 명령어 주소 흐름이 아래처럼 교차된다.

```text
Process 1: 245, 246, 247, 245, 246
─── [context-switch instruction] ───
Process 2:  10,  11,  12,  13
─── [context-switch instruction] ───
Process 1: 247, 245, 246, ...
```

| 비교 항목 | Process | Thread (동일 프로세스 내) |
|---|---|---|
| **주소 공간** | 프로세스마다 완전히 분리 | Text, Data/BSS, Heap, 열린 FD 공유 (자신의 Stack·PC·레지스터만 독립) |
| **생성·전환 비용** | 상대적으로 큼 | 상대적으로 작음 |
| **오류 격리** | 높음 (하나가 죽어도 다른 프로세스는 살아남음) | 낮음 (스레드 하나가 `SIGSEGV`로 터지면 프로세스 전체가 같이 죽는다) |
| **통신 방식** | 별도 IPC 필요 (`pipe`, FIFO, 공유 메모리, 소켓 등) | 프로세스 내 메모리 직접 공유 |
| **핵심 설계 과제** | 자식 수거(`wait`)와 IPC 프로토콜 | 공유 데이터 동기화(Mutex, Condition Variable, Semaphore) |

격리가 우선이면 프로세스를, 가벼운 전환과 메모리 공유가 우선이면 스레드를 고르게 된다. (물론 스레드를 고르는 순간 동기화라는 새로운 숙제가 따라온다.)

---

## 4. 안전한 시스템 함수를 짤 때 챙겨야 할 6가지 원칙

재사용할 수 있는 C 라이브러리나 유틸리티 함수를 작성할 때 기준 삼기 좋은 6가지 원칙을 정리해 보았다.

1. **함수 안에서 마음대로 `exit()`하지 않는다**: 오류 값을 호출자에게 돌려주어 복구할지 종료할지 호출자가 결정하게 둔다.
2. **버퍼 크기를 임의로 가정하지 않는다**: 적당히 크겠거니 하고 고정 상수를 가정하는 습관이 버퍼 오버플로의 출발점이다.
3. **임의 숫자 대신 시스템 표준 한계 상수를 쓴다**: `<limits.h>`의 `PATH_MAX`처럼 OS가 정의한 상수를 활용한다.
4. **명확한 의도가 없다면 입력 매개변수 값을 건드리지 않는다**: 호출자 쪽 데이터가 몰래 변조되지 않게 `const`를 적극 쓴다.
5. **스택(자동 변수)으로 충분하면 `static`이나 `malloc`을 피한다**: 불필요한 공유 상태와 메모리 누수 여지를 줄여 준다.
6. **모든 `malloc` 계열 호출은 짝이 되는 `free`까지 끝까지 추적한다**: `NULL` 반환 검사와 해제 소유권을 분명히 한다.

---

## 5. 명령행 인자(`argc`, `argv`)와 환경 변수(`environ`)

### 5.1 `argv[]`는 결국 문자열 포인터 배열이다
셸에서 `./mine -c 10 2.0`을 치면 `main(int argc, char *argv[])`의 `argv`에는 각 토큰의 널 종료 문자열을 가리키는 포인터들이 줄지어 들어온다.

```text
argc = 4
argv[0] ──► "./mine\0"
argv[1] ──► "-c\0"
argv[2] ──► "10\0"
argv[3] ──► "2.0\0"
argv[4] ──► NULL
```

모든 인자는 문자열로 넘어오기 때문에 숫자로 쓰려면 `atoi()`나 오류 검사까지 되는 `strtol()`로 변환한 뒤 범위를 확인해야 한다. 임의의 문자열 하나를 이런 `argv` 형태의 토큰 배열로 직접 쪼개야 한다면 `makeargv()` 같은 보조 함수를 따로 두는 편이 낫다.

### 5.2 환경 변수(`environ`, `getenv`)와 POSIX 표준 18종

프로세스의 환경은 `extern char **environ;`이 가리키는 `NAME=VALUE` 문자열 배열(끝은 `NULL`)이며, 터미널에서 `env` 명령으로 전체를 확인할 수 있다.

```c
#include <stdio.h>
#include <stdlib.h>

extern char **environ;

int main(void) {
    /* char *getenv(const char *name); — 미존재 시 NULL 반환 */
    const char *home = getenv("HOME");
    printf("HOME = %s\n", home ? home : "(unset)");

    /* environ 전체 순회 */
    for (int i = 0; environ[i] != NULL; i++) {
        printf("%s\n", environ[i]);
    }
    return 0;
}
```

환경 변수는 크론이나 컨테이너, 데몬 환경에서 비어 있는 경우가 흔하므로 `getenv()` 반환값의 `NULL` 검사는 빼먹지 말아야 한다. POSIX 표준이 정의하는 대표 환경 변수 18종은 다음과 같다.
- **경로·사용자·터미널**: `HOME`, `LOGNAME`, `PATH`, `PWD`, `SHELL`, `TERM`, `TMPDIR`, `COLUMNS`, `LINES`, `TZ`(시간대)
- **로케일(국제화)**: `LANG`, `LC_ALL`, `LC_COLLATE`, `LC_CTYPE`, `LC_MESSAGES`, `LC_MONETARY`, `LC_NUMERIC`, `LC_TIME`

---

## 6. `strtok`의 재진입성 문제(`strtok_r`)와 `static`의 두 가지 역할

### 6.1 멀티스레드도 아닌데 깨지는 `strtok()` (`wordaverage` 예제)

문자열을 구분자로 나눌 때 자주 쓰게 되는 `strtok()`에는 주의할 점이 있다. 다음 파싱 위치를 라이브러리 내부의 **정적(`static`) 포인터**에 보관한다는 점이다. 그래서 멀티스레드는 물론이고 **단일 스레드에서 함수를 중첩 호출**하기만 해도 상태가 꼬인다.

- **문제 상황**: 바깥 함수 `wordaverage()`가 여러 줄 텍스트를 `"\n"`으로 나누려고 `strtok()`를 부른 뒤, 각 줄마다 안쪽 함수 `wordcount()`가 단어를 `" "`으로 세려고 또 `strtok()`를 부르면, 안쪽 호출이 바깥의 정적 포인터를 덮어써 두 번째 줄부터 파싱이 끊긴다.
- **해결 (POSIX `strtok_r`)**: 라이브러리 내부 `static` 대신 호출자가 직접 상태 포인터(`char *lasts`)를 들고 다니게 바꾼다.

```c
#include <string.h>

/* char *strtok_r(char *restrict s, const char *restrict sep, char **restrict lasts); */
static int wordcount(char *line) {
    char *lasts = NULL;
    int count = 0;
    if (strtok_r(line, " \t", &lasts) == NULL) return 0;
    count = 1;
    while (strtok_r(NULL, " \t", &lasts) != NULL) count++;
    return count;
}

double wordaverage(char *text) {
    char *lasts = NULL;
    int lines = 0, words = 0;
    char *nextline = strtok_r(text, "\n", &lasts);
    while (nextline != NULL) {
        words += wordcount(nextline);   /* 독립된 lasts를 쓰므로 바깥 상태 유지 */
        lines++;
        nextline = strtok_r(NULL, "\n", &lasts);
    }
    return lines ? (double)words / lines : 0.0;
}
```

> **한 가지 더**: `strtok_r()`라고 해서 입력 문자열을 건드리지 않는 건 아니다. 원본 `s`의 구분자 자리에 직접 `'\0'`을 덮어쓰므로, 문자열 리터럴을 넘기거나 여러 스레드가 같은 버퍼를 동시에 `strtok_r()`에 넘기면 여전히 문제가 생긴다.

### 6.2 C에서 `static`이 가지는 두 가지 쓰임새
1. **함수 내부 `static` 변수**: 함수가 끝나도 값이 유지되지만, 방금 본 `strtok()`처럼 숨은 공유 상태가 되어 재진입성과 스레드 안전성을 해칠 수 있다.
2. **파일 스코프 `static` 변수·함수 (Internal Linkage — 캡슐화)**: 파일 최상단에 `static`을 붙인 전역 변수나 보조 함수는 **그 `.c` 파일 밖에서는 직접 참조·링크할 수 없다**. 외부에는 헤더(`.h`)의 공개 접근자(Accessor) 함수만 열어 두고 내부 구현을 숨기는 C 언어의 정석 캡슐화 기법이다.

---

## 7. 프로세스의 끝맺음: `exit`, `_Exit`, `_exit`와 `atexit()`

프로세스가 정상적으로 끝나는 경로는 네 가지다: ① `main()`에서 명시적 `return`, ② `main()`의 닫는 중괄호(`}`)에 도달하는 **암시적 반환(Implicit Return)**, ③ `exit()`, ④ `_Exit()` / `_exit()` 호출.

| 종료 방식 | `atexit()` 핸들러 실행 | `stdio` 버퍼 flush 및 스트림 닫기 | 주된 용도 |
|---|---|---|---|
| `exit(status)` / `main` 반환 | 실행 (등록의 **역순**) | 수행함 | 일반적인 정상·오류 종료 |
| `_Exit(status)` (C99) / `_exit(status)` (POSIX) | **실행 안 함** | **수행 안 함** (즉시 커널 종료) | `fork()` 후 `exec()` 실패한 자식, 시그널 핸들러 내부 종료 |
| `abort()` / 치명적 시그널 | 실행 안 함 | 보장 안 됨 | 비정상 종료 (코어 덤프 생성 가능) |

`fork()` 직후 `exec()`에 실패한 자식에서 `exit()` 대신 **`_exit()`**을 쓰는 이유도 챙겨 두어야 한다. `fork()`가 부모의 미출력 `stdio` 버퍼까지 복사해 오기 때문에 자식이 `exit()`으로 버퍼를 비우면 부모의 출력이 두 번 중복 출력될 수 있다.

### `atexit()`으로 종료 정리 걸어 두기 (`showtimes` 예제)

```c
#include <stdio.h>
#include <stdlib.h>

/* int atexit(void (*func)(void)); — 성공 0, 실패 비0 (최소 32개 이상 등록 지원) */
static void showtimes(void) {
    /* 정상 종료 시 누적 CPU 시간 출력 또는 임시 파일 정리 수행 */
    fprintf(stderr, "Process exiting cleanly.\n");
}

int main(void) {
    if (atexit(showtimes) != 0) {
        fprintf(stderr, "Failed to install atexit handler\n");
        return 1;
    }
    return 0;   /* 반환 시 등록된 showtimes()가 자동 호출됨 */
}
```

---

### 관련 문서
- 이전: [C의 오류 처리와 Buffer Overflow](../02-os-concurrency-and-safety/error-handling-and-buffer-overflow.md)
- 다음: [UNIX 프로세스 제어: fork, wait, exec](./unix-process-control.md)
- 명령행 인자와 다중 프로세스 실습: [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](../99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)

[← 이전: C 오류 처리와 Buffer Overflow](../02-os-concurrency-and-safety/error-handling-and-buffer-overflow.md) · [US6B 목차](../README.md) · [다음: UNIX 프로세스 제어 →](./unix-process-control.md)
