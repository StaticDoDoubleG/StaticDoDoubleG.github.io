---
title: 리눅스 C 개발 환경 구축과 분할 컴파일 실습 (HW1, EX)
description: Linux C 개발 환경 점검(gcc, ls -l, /etc/os-release) 과제(HW1)와 다중 파일 헤더·소스 분할 컴파일에서 발생하는 전형적인 버그(헤더 정의 중복, 포인터 미증가 무한 루프, 형식 지정자 불일치) 분석(EX)
course: US6B
theme: 99-labs-and-assignments
order: 901
tags: [Lab, HW1, Linux, GCC, Compilation, Debugging, Header-Files]
---

# 리눅스 C 개발 환경 구축과 분할 컴파일 실습 (HW1, EX)

[셸, UNIX 파일 시스템, 파일 권한과 vi 편집기](../01-linux-environment/shell-filesystem-and-permissions.md)와 [C 컴파일 파이프라인, 디버깅(gdb)과 Make](../01-linux-environment/c-build-gdb-and-make.md)에서 다룬 내용을 실제 Linux 터미널에서 검증한 초기 실습(`EX`)과 첫 과제(`HW1`) 기록을 정리해 보았다.

---

## 1. Linux C 개발 환경 검증 (HW1)

### 1.1 과제 요구사항과 확인 절차
모든 실습과 과제가 POSIX/Linux 시스템 콜을 전제로 진행되므로, 첫 과제(`HW1`)에서는 Linux(또는 WSL) 환경에 `gcc` 툴체인이 정상 설치되었는지와 기본 CLI 워크플로를 검증했다.

1. 표준 출력으로 식별 문자열을 출력하는 단일 C 소스 파일(`hello_env.c`) 작성
2. `gcc`로 실행 파일 컴파일 및 실행 (`./hello_env`)
3. `ls -l`로 소스 파일과 실행 파일의 권한 비트(`-rw-r--r--` vs `-rwxr-xr-x`) 대조
4. `cat /etc/os-release`로 현재 커널·배포판 환경 기록

```c
/* hello_env.c */
#include <stdio.h>

int main(void) {
    printf("System Programming Linux Environment Ready\n");
    return 0;
}
```

```bash
$ gcc -Wall -Wextra hello_env.c -o hello_env
$ ./hello_env
System Programming Linux Environment Ready
$ ls -l hello_env.c hello_env
-rw-r--r-- 1 student student    98 Sep 16 10:00 hello_env.c
-rwxr-xr-x 1 student student 16048 Sep 16 10:00 hello_env
$ cat /etc/os-release
```

### 1.2 `ls -l` 출력에서 확인할 포인트
- 소스 파일(`hello_env.c`)은 일반 텍스트이므로 실행 비트가 없는 `644`(`-rw-r--r--`)로 생성된다.
- 링커가 만든 실행 파일(`hello_env`)은 `0777 & ~umask`(기본 `umask 0022` 기준 `755`, `-rwxr-xr-x`)로 자동 부여되어 `./hello_env`로 바로 실행할 수 있다.
- 소스 파일이 ~100바이트에 불과해도 실행 바이너리가 ~16KB인 이유는 ELF 헤더, 동적 링커 정보, C 런타임 스타트업 코드(`_start`)가 함께 묶이기 때문이다.

---

## 2. 다중 파일 헤더·소스 분할 컴파일 디버깅 (EX)

초기 실습에서는 `hellolinux.c`, `hello.h`, `hello.c` 세 파일로 분할 컴파일을 연습하면서 C 헤더·링크 규칙을 어겼을 때 발생하는 전형적인 문제들을 확인했다.

### 2.1 실습 코드에서 드러난 4가지 전형적 버그

초기 작성 코드에는 시스템 프로그래밍 입문 단계에서 가장 자주 겪는 실수 네 가지가 동시에 들어 있었다.

```c
/* 문제가 있는 초기 hello.h */
#include <stdio.h>
int hello() {                          /* 1) 헤더 파일에 함수 본문을 직접 정의 */
    printf("Hello Linux!\n");
    return 0;
}

void copy(char *dst, char *src) {
    while (*src != '\0') {             /* 2) src 포인터를 증가시키지 않아 무한 루프 + 복사 누락 */
        printf("Hello SP!\n");
    }
}
```

```c
/* 문제가 있는 초기 hellolinux.c */
#include <stdio.h>
#include "hello.h"

int main(void) {
    char dst[20];
    hello();
    copy(dst, "Hello SP!");
    printf("%s\n", &dst);              /* 3) &dst는 char (*)[20] 타입 (dst는 char *로 붕괴) */
    return 0;                          /* 4) copy가 dst에 쓰지 않아 미초기화 스택 출력 */
}
```

| 번호 | 문제 지점 | 실제 증상 | 근본 원인과 교정 |
|---|---|---|---|
| **1** | 헤더(`hello.h`)에 함수 본문 직접 구현 + `hello.c`에 동일 이름(`void hello()`) 재정의 | `multiple definition of 'hello'` 링크 오류 또는 반환 타입 충돌 | 헤더에는 **Include Guard + 함수 프로토타입 선언만** 두고, 구현은 `.c` 파일 한 곳에만 둔다. |
| **2** | `while (*src != '\0')` 내부에서 `src` 미증가 및 `dst` 복사 생략 | 무한 루프 발생, `dst` 미초기화 | `*dst++ = *src++` 후 종료 문자 `'\0'` 기록(및 대상 버퍼 크기 제한) 필요 |
| **3** | `printf("%s\n", &dst)` | `-Wall` 컴파일 시 `format '%s' expects 'char *', but argument has type 'char (*)[20]'` 경고 | 배열 이름 `dst` 자체가 첫 원소 포인터(`char *`)로 변환되므로 `dst`를 전달한다. |
| **4** | `dst` 경계 크기 미전달 | `src`가 20바이트 이상이면 [Buffer Overflow](../02-os-concurrency-and-safety/error-handling-and-buffer-overflow.md) 유발 | `size_t dst_size`를 함께 받아 최대 `dst_size - 1`바이트까지만 복사하고 `'\0'` 종료 |

### 2.2 올바르게 분리한 헤더·구현·호출 구조

```c
/* hello.h */
#ifndef HELLO_H
#define HELLO_H

#include <stddef.h>

void hello(void);
void safe_copy(char *dst, size_t dst_size, const char *src);

#endif
```

```c
/* hello.c */
#include "hello.h"
#include <stdio.h>

void hello(void) {
    printf("Hello Linux!\n");
}

void safe_copy(char *dst, size_t dst_size, const char *src) {
    if (dst_size == 0) return;
    size_t i = 0;
    while (i + 1 < dst_size && src[i] != '\0') {
        dst[i] = src[i];
        i++;
    }
    dst[i] = '\0';
}
```

```c
/* hellolinux.c */
#include "hello.h"
#include <stdio.h>

int main(void) {
    char dst[20];
    hello();
    safe_copy(dst, sizeof dst, "Hello SP!");
    printf("%s\n", dst);
    return 0;
}
```

```bash
gcc -Wall -Wextra -c hello.c
gcc -Wall -Wextra -c hellolinux.c
gcc hello.o hellolinux.o -o helloLinux
./helloLinux
```

`-Wall -Wextra` 옵션을 기본으로 켜 두는 것만으로도 타입 불일치(`&dst`), 미초기화 변수, 암시적 함수 선언 같은 실수를 실행 전에 즉시 잡아낼 수 있다.

---

### 관련 문서
- Linux CLI 및 권한 이론: [셸, UNIX 파일 시스템, 파일 권한과 vi 편집기](../01-linux-environment/shell-filesystem-and-permissions.md)
- 컴파일·링크·Make 이론: [C 컴파일 파이프라인, 디버깅(gdb)과 Make](../01-linux-environment/c-build-gdb-and-make.md)
- 다음 실습: [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](./multiprocess-prime-and-pipe-ipc.md)

[← 이전: 임계 구역과 세마포어](../08-threads-and-synchronization/semaphores-and-critical-sections.md) · [US6B 목차](../README.md) · [다음: 다중 프로세스 소수 탐색과 Pipe IPC →](./multiprocess-prime-and-pipe-ipc.md)
