---
title: C의 오류 처리와 Buffer Overflow
description: 결함 허용성과 C 반환값·errno 규약, 문자열 버퍼와 '\0' 종료 문자, 스택 활성화 레코드 구조와 Buffer Overflow 메커니즘, checkpasstest 인증 우회 예제, Morris 웜·Telnet 사례와 방어 원칙
course: US6B
theme: 02-os-concurrency-and-safety
order: 4
tags: [C, Error-Handling, errno, Buffer-Overflow, Stack-Frame, Security]
---

# C의 오류 처리와 Buffer Overflow

시스템 프로그래밍 초반부에서 가장 현실적으로 와닿는 주제가 오류 처리와 Buffer Overflow다. 프로그램은 항상 정상 입력만 받으리라는 보장이 없고, 디스크 공간 부족이나 권한 거부, 버퍼 크기를 넘는 입력은 언제든 들어올 수 있다. 그런데 C 언어는 프로그래머가 반환값을 무시해도, 배열 경계를 넘겨 인접 메모리를 덮어써도 컴파일 시점에 막지 않는다. C에서 **"실행됐다"**와 **"올바르게 처리됐다"**가 전혀 같은 말이 아닌 이유다.

---

## 1. 오류 경로를 예외가 아닌 정상 흐름으로 보기

**결함 허용성(Fault Tolerance)**이라고 하면 거창하게 들리지만, C 코드 수준에서는 생각보다 단순한 습관에서 시작된다. 정상적으로 끝나는 경로에서만 `close()`나 `free()`를 챙기고 오류 분기에서는 그냥 `return -1;` 해 버리면, 장애가 난 바로 그 순간부터 파일 디스크립터와 메모리가 새기 시작한다. Java나 Rust가 런타임 예외나 컴파일러 검사로 막아 주는 일들을 C에서는 결국 프로그래머 본인이 일일이 챙겨야 한다.

### 1.1 UNIX 시스템 콜 반환값과 `errno`

전통적인 UNIX 시스템 콜과 C 라이브러리 함수는 실패 여부를 특수 반환값으로 알리고, 구체적인 사유를 스레드별 오류 번호인 **`errno`**에 남긴다.

| 반환값 | 일반적인 의미 | 대표 함수 |
|---|---|---|
| `-1` | 시스템 콜 실패 (`errno` 설정) | `open`, `read`, `write`, `close`, `fork`, `wait`, `stat`, `pipe` |
| `NULL` | 포인터 반환 함수의 실패 | `malloc`, `fopen`, `fgets`, `getenv` |
| `0` | 성공, 또는 파일 끝(EOF) 등 함수별 특수 의미 | `close` 성공, `read` EOF, `fork` 자식 프로세스 |
| 양수 | 처리 바이트 수, 파일 디스크립터, 자식 PID 등 | `open`, `read`, `write`, `fork` 부모, `wait` |

### `errno` 다룰 때 빠지기 쉬운 함정들

1. **반환값으로 실패를 먼저 확인한 직후에 `errno`를 읽는다.** 성공한 함수는 이전의 `errno`를 `0`으로 지워 주지 않는다.
2. **다른 함수 호출 전에 `errno`를 미리 복사해 둔다.** `fprintf`나 `close`는 물론 **`strerror()` 자체도 내부적으로 `errno`를 바꿀 수 있다**.
3. **라이브러리·보조 함수는 실패했다고 안에서 마음대로 `exit()`하지 않는다.** 복구할지 죽을지는 호출자가 결정해야 함수가 재사용된다.
4. **최신 POSIX API 예외 (`pthread_*` 등)**: [POSIX Threads](../08-threads-and-synchronization/posix-threads-and-lifecycle.md) 계열 함수는 `-1`과 `errno`를 쓰지 않고 **성공 시 `0`, 실패 시 양수 오류 번호를 반환값으로 직접 돌려준다**. 습관대로 `perror()`를 찍으면 `Success` 같은 엉뚱한 메시지가 나오니 반드시 `strerror(err)`를 써야 한다.

```c
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>   /* void perror(const char *s); */
#include <string.h>  /* char *strerror(int errnum); */

int open_readonly(const char *path) {
    int fd = open(path, O_RDONLY);
    if (fd == -1) {
        int saved_errno = errno;  /* 다른 함수 호출 전 보존 */
        fprintf(stderr, "open(%s) failed: %s\n", path, strerror(saved_errno));
        errno = saved_errno;
        return -1;
    }
    return fd;
}
```

간단히 원인만 출력하고 싶을 때는 `perror("open")`으로 충분하며, 필요한 헤더와 정확한 시그니처는 `man` 페이지 상단의 **SYNOPSIS** 박스에서 바로 확인할 수 있다.

---

## 2. 문자열 버퍼와 종료 문자(`\0`)

C 문자열은 끝을 표시하기 위해 반드시 널 종료 문자 **`\0`**(1바이트)를 달고 다닌다. 그래서 `char buf[80]`에 안전하게 넣을 수 있는 최대 문자 수는 80개가 아니라 **`79`개**다. 1바이트 차이를 대수롭지 않게 넘겼다가 `Off-by-one` 버그를 만드는 일이 생각보다 흔하다.

```c
char buf[80];

/* 위험: 입력 길이를 전혀 제한하지 않음 */
scanf("%s", buf);

/* 안전: 종료 문자 '\0' 공간 1바이트를 남기고 최대 79문자만 읽음 */
scanf("%79s", buf);
```

공백이 들어간 한 줄을 통째로 받을 때는 버퍼 크기를 명시하는 `fgets()`를 쓰는 편이 낫다.

```c
char buf[80];
if (fgets(buf, sizeof buf, stdin) == NULL) {
    if (feof(stdin)) {
        /* 정상적인 EOF */
    } else {
        perror("fgets");
    }
}
```

`fgets()`는 최대 `sizeof buf - 1`개의 문자를 읽고 알아서 `\0`을 붙여 준다. 다만 입력 줄이 버퍼 안에 다 들어가면 개행 문자(`\n`)까지 함께 따라오므로, `strcmp`로 비교하기 전에는 필요에 따라 끝 개행을 걷어 내야 한다.

---

## 3. 스택 구조와 Buffer Overflow: 왜 옆 변수가 바뀔까?

**Buffer Overflow**는 입력 데이터가 할당된 버퍼 경계를 넘어 인접한 메모리 영역까지 덮어쓰는 현상이다.

![프로세스 메모리 구조와 스택 버퍼 오버플로](../assets/process-memory-and-overflow.svg)

함수가 호출되면 **스택(Stack)**(보통 높은 주소 → 낮은 주소 방향 성장)에 그 함수의 **활성화 레코드(Activation Record / Stack Frame)**가 만들어진다. 지역 배열, 다른 지역 변수, 호출자의 저장된 프레임 포인터(Saved FP), 그리고 함수가 끝나면 돌아갈 **반환 주소(Return Address)**가 그 안에 나란히 놓인다.

문제는 버퍼에 문자열을 채울 때 주소가 **낮은 쪽에서 높은 쪽으로** 증가한다는 점이다. 경계 검사가 없으면 배열을 뚫고 나온 바이트들이 그대로 옆 지역 변수 → Saved FP → Return Address를 차례로 밀어 버린다.

### 3.1 `checkpasstest.c` 인증 우회 예제

버퍼 오버플로가 단순히 프로그램이 뻗는 수준에서 끝나지 않는다는 걸 가장 직관적으로 보여 주는 예제가 `checkpasstest.c`다.

```c
/* checkpasstest.c 핵심 구조: 경계 검사 없는 입력 */
int checkpass(void) {
    int x = 0;
    char a[9];

    fprintf(stderr, "a at %p and\nx at %p\n", (void *)a, (void *)&x);
    printf("Enter a short word: ");
    scanf("%s", a);                 /* a[9] 크기 제한 없음 */
    if (strcmp(a, "mypass") == 0)
        x = 1;
    return x;
}
```

1. 전형적인 32비트 스택 프레임 배치(주소 `1000`~`1024`)를 보면 낮은 주소부터 **`a[9]` (`1000–1009`, 9바이트) → `unused` 정렬 패딩 (`1009–1012`, 3바이트) → `int x` (`1012–1016`, 4바이트) → `Saved FP` (`1016–1020`) → `Return Address` (`1020–1024`)** 순으로 놓인다.
2. `"mypass"`를 넣으면 `x = 1`, 짧은 틀린 단어를 넣으면 `x = 0`으로 문제없이 동작한다.
3. 그런데 **`a[9]`(9바이트) + `unused`(3바이트) = 12바이트**를 넘어 **13문자** 이상의 아무 문자열을 밀어 넣으면, 13번째 문자가 `x`의 첫 바이트(`1012`)를 `0`이 아닌 값으로 덮어써 버린다.
4. 결국 **비밀번호가 틀렸는데도 `checkpass()`가 `0`이 아닌 값(참)을 돌려줘 인증이 통과**된다. 거기서 더 길게 넣으면 `Return Address`까지 덮여 `SIGSEGV`로 크래시가 나거나, 악의적인 주소로 제어 흐름을 꺾을 수도 있다.

물론 현대 환경에서는 컴파일러 최적화, 변수 재배치, 스택 카나리(Stack Canary), ASLR 등 때문에 정확히 몇 글자에서 덮이는지는 실행 환경마다 달라진다. 13글자라는 숫자를 외우는 것보다 **"경계 검사가 빠지면 데이터와 제어 정보가 한꺼번에 오염될 수 있다"**는 원리 자체를 머리에 박아 두는 게 중요하다.

### 3.2 안전하게 고쳐 쓰기

입력 단계에서 길이를 제한(`scanf("%8s", a)` 또는 `fgets`)하고, 문자열을 복사해야 한다면 대상 버퍼 크기와 `\0` 자리를 먼저 검사한다.

```c
#include <string.h>

int check_password_safe(const char *input) {
    char password[9];
    size_t len = strlen(input);

    if (len >= sizeof password) {
        return 0;  /* 버퍼 크기 이상이면 즉시 거부 */
    }
    memcpy(password, input, len + 1);  /* '\0' 포함 안전 복사 */
    return strcmp(password, "mypass") == 0;
}
```

---

## 4. 오버플로가 유독 무서운 이유와 보안 사례

배열 밖으로 메모리를 건드렸을 때 바로 뻗어 주면 차라리 고치기라도 쉽다. 정말 골치 아픈 건 **당장 아무 일도 안 벌어지는 경우가 많다는 점**이다.

| 침범 대상 | 나타나는 결과 |
|---|---|
| 미사용 패딩 공간 (`unused`) | 겉보기엔 멀쩡하게 돌아간다 (가장 늦게 발견되는 잠복 버그) |
| 인접 지역 변수 (`x`) | 인증 플래그·루프 카운터 등 프로그램 논리가 조용히 뒤틀림 |
| 잘못된 주소의 반환 주소 | `SIGSEGV` 충돌 및 코어 덤프(Core Dump) 생성 |
| 공격자가 조작한 반환 주소 | 임의 코드 실행(Arbitrary Code Execution)으로 제어 흐름 탈취 |

실제로 역사에 남은 보안 사고들도 이 지점에서 터졌다.
- **1988년 Robert Morris 웜**: 1988년 11월 2일, `finger` 데몬이 길이 제한 없는 `gets()`를 쓰다가 버퍼 오버플로에 뚫려 초기 인터넷 호스트 다수가 마비되었다.
- **Telnet 데몬 인증 우회**: 비밀번호 검사 함수의 반환값(`1`/`0`)을 오버플로로 덮어쓰면 틀린 비밀번호로도 셸을 따낼 수 있으며, 하필 `root` 권한으로 돌아가는 데몬이라면 그대로 **관리자 권한 상승(Privilege Escalation)**으로 직결된다.

---

## 5. C 코드를 짤 때 지키려는 방어 원칙

- **경계와 `\0` 명시**: `gets`, `strcpy`, `sprintf`, 길이 없는 `scanf("%s")` 대신 `fgets`, `snprintf`, 길이 검사 후 `memcpy`를 쓴다.
- **반환값 검사 생활화**: 시스템 콜의 `-1`과 할당 함수의 `NULL`을 확인하고 실패 직후 `errno`를 해석한다.
- **미초기화 포인터 금지**: `read()`나 `scanf()`에 넘기는 포인터가 실제로 확보된 메모리를 가리키는지 확인한다.
- **오류 경로에서도 뒷정리**: 실패 분기에서도 열린 FD, 힙 메모리, 락을 빠뜨리지 않고 해제한다.
- **최소 권한 실행**: 네트워크 서비스나 데몬에는 꼭 필요한 경우가 아니면 `root` 권한을 쥐여 주지 않는다.

---

### 관련 문서
- 이전: [운영체제 자원 관리, 동시성, 인터럽트와 시그널](./os-resources-concurrency-and-interrupts.md)
- 다음: [Program, Process와 Thread](../03-processes-and-control/programs-processes-and-threads.md)
- 메모리 6영역과 활성화 레코드 상세: [Program, Process와 Thread](../03-processes-and-control/programs-processes-and-threads.md)
- 버퍼 크기와 `read`/`write` 안전 처리: [UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)

[← 이전: OS 자원과 인터럽트·시그널](./os-resources-concurrency-and-interrupts.md) · [US6B 목차](../README.md) · [다음: Program, Process와 Thread →](../03-processes-and-control/programs-processes-and-threads.md)
