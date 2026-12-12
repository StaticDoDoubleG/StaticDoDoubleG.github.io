---
title: C 컴파일 파이프라인, 디버깅(gdb)과 Make
description: 전처리·컴파일·어셈블·링크 4단계 빌드 흐름, 헤더와 다중 소스 분할 컴파일, 컴파일 오류 vs 링크 오류 진단, gdb 핵심 디버깅 명령, Makefile 의존성 규칙과 증분 빌드
course: US6B
theme: 01-linux-environment
order: 2
tags: [C, GCC, Linker, gdb, Make, Makefile, Build-System]
---

# C 컴파일 파이프라인, 디버깅(`gdb`)과 `Make`

Python이나 JavaScript처럼 스크립트를 바로 실행하는 환경에 익숙하다가 C로 돌아오면, 코드를 고칠 때마다 컴파일을 거쳐야 하는 과정이 번거롭게 느껴진다. 하지만 전처리부터 링크까지 이어지는 파이프라인을 이해해 두면, 빌드 오류가 났을 때 문법 문제인지 헤더 문제인지 링커 문제인지 바로 구분할 수 있다. C 빌드 흐름과 `gdb`, `Makefile`의 핵심을 정리해 보았다.

---

## 1. `gcc` 한 줄 뒤에서 벌어지는 4단계

평소에는 `gcc hello.c -o hello` 한 줄로 끝내지만, 내부적으로는 네 개의 도구가 차례대로 바통을 넘겨받으며 실행 파일을 빚어낸다.

```text
hello.c ──(1. 전처리 cpp)──► hello.i ──(2. 컴파일 cc1)──► hello.s
                                                              │
hello ◄──(4. 링크 ld)── hello.o + libc ◄──(3. 어셈블 as)──────┘
```

| 단계 | 수행 작업 | 산출물 | 확인용 옵션 |
|---|---|---|---|
| **1. 전처리 (Preprocessing)** | `#include` 파일 삽입, `#define` 매크로 치환, 주석 제거 | `.i` | `gcc -E hello.c` |
| **2. 컴파일 (Compilation)** | C 문법·타입 검사 후 대상 아키텍처의 어셈블리 코드 생성 | `.s` | `gcc -S hello.c` |
| **3. 어셈블 (Assembly)** | 어셈블리 코드를 기계어 오브젝트 파일로 변환 | `.o` | `gcc -c hello.c` |
| **4. 링크 (Linking)** | 여러 `.o` 파일과 표준 라이브러리(`libc`)의 심볼 참조를 연결해 실행 파일 생성 | 실행 파일(ELF) | `gcc a.o b.o -o app` |

### 컴파일과 실행 기본기

Linux/UNIX 환경의 대표 C/C++ 컴파일러로는 `gcc`(GNU C Compiler), `cc`(시스템 기본 C 컴파일러 심볼릭 링크), `g++`(C++ 컴파일러)가 있으며, 여기서는 `gcc` 기준으로 살펴보겠다.

```bash
gcc hello.c                          # 기본 출력 파일명: a.out
./a.out

gcc -Wall -Wextra hello.c -o hello   # 경고 활성화 + 출력 파일명 지정
./hello
```

실행할 때 그냥 `hello`가 아니라 굳이 `./hello`라고 현재 경로를 붙여야 하는 이유는 보안상 `.`이 기본 `PATH`에 빠져 있기 때문이다. 만약 실행했는데 `Permission denied`가 뜬다면 `ls -l hello`로 실행 비트(`x`)부터 확인하고 필요 시 `chmod u+x hello`를 주면 된다.

---

## 2. 파일이 여러 개로 나뉘기 시작할 때: 분할 컴파일과 오류 진단

처음에야 `main.c` 하나로 버티지만, 코드가 조금만 길어져도 인터페이스 선언은 헤더(`.h`)에 두고 구현은 여러 `.c` 파일로 쪼개게 된다.

```c
/* message.h */
#ifndef MESSAGE_H
#define MESSAGE_H

void print_message(void);

#endif
```

```c
/* main.c */
#include "message.h"

int main(void) {
    print_message();
    return 0;
}
```

```bash
# 한 번에 컴파일 및 링크
gcc -Wall -Wextra main.c message.c -o app

# 단계별 분할 컴파일 (파일이 많아질수록 이 방식이 유리하다)
gcc -Wall -Wextra -c main.c       # main.o 생성
gcc -Wall -Wextra -c message.c    # message.o 생성
gcc main.o message.o -o app       # 오브젝트 파일 링크
```

### 컴파일 오류인가, 링크 오류인가?

빌드가 깨졌을 때 메시지 첫 줄만 보고도 어느 단계에서 막혔는지 구분할 줄 알면 디버깅 시간이 확 줄어든다.

| 구분 | 발생 단계 | 대표 메시지 | 흔한 원인과 해결 |
|---|---|---|---|
| **컴파일 오류** | 전처리 / 컴파일 (`-c` 단계) | `No such file or directory`, `implicit declaration of function`, `conflicting types` | 헤더 누락(`#include`), 함수 프로토타입 불일치, 문법·타입 오류 → 헤더 경로와 선언 확인 |
| **링크 오류** | 링크 (`ld` 단계) | `undefined reference to 'print_message'`, `multiple definition of '...'` | 선언은 있지만 구현 `.c`/`.o` 파일을 명령에서 빠뜨림, `-lm`/`-lpthread` 같은 라이브러리 플래그 누락, 헤더에 함수 본문을 직접 적어 중복 심볼 발생 |

예를 들어 `main.c`에 `message.h`를 잘 포함해 놓고 정작 `gcc main.c -o app`처럼 `message.c`를 빼먹으면, 컴파일러는 "선언은 있으니까 구현은 나중에 링커가 찾겠지" 하고 통과시킨 뒤 링커가 `undefined reference`를 뱉는다. 반대로 헤더에 `int hello()`라고 선언하고 `.c`에는 `void hello()`로 구현하면 컴파일 단계에서 타입 충돌(`conflicting types`)로 바로 잡힌다.

---

## 3. `printf` 디버깅의 한계와 `gdb`

가벼운 버그는 중간에 `printf`를 몇 줄 넣어 잡아낼 수 있지만, 시스템 프로그래밍에서 만나는 `Segmentation fault`, 포인터 오염, 자식 프로세스 분기 같은 문제는 출력만으로는 원인을 쫓기 어렵다. 이럴 때는 `-g` 옵션으로 디버깅 심볼을 넣어 컴파일한 뒤 **`gdb`**를 쓰는 편이 낫다.

```bash
gcc -g -Wall -Wextra main.c message.c -o app
gdb ./app
```

| `gdb` 명령 | 축약 | 동작 |
|---|---|---|
| `break main` / `break main.c:12` | `b` | 함수 또는 특정 줄에 중단점(Breakpoint) 설정 |
| `run arg1 arg2` | `r` | 지정한 명령행 인자로 프로그램 실행 |
| `next` | `n` | 현재 줄 실행 (함수 내부로 들어가지 않음, Step Over) |
| `step` | `s` | 현재 줄 실행 (함수 내부로 진입, Step Into) |
| `continue` | `c` | 다음 중단점까지 계속 실행 |
| `print var` / `print &var` | `p` | 변수 값 또는 메모리 주소 출력 |
| `backtrace` | `bt` | 현재 함수 호출 스택(Call Stack) 추적 |
| `info locals` | `i locals` | 현재 스택 프레임의 모든 지역 변수 확인 |
| `quit` | `q` | 디버거 종료 |

프로그램이 비정상 종료하며 `core` 파일을 남겼다면 `gdb ./app core`로 종료 시점의 호출 스택(`bt`)과 변수 상태를 사후 분석할 수도 있다.

---

## 4. `Makefile`: 매번 긴 `gcc` 명령을 치지 않기 위해

소스 파일이 서너 개만 넘어가도 수정할 때마다 긴 `gcc` 명령을 다시 치는 건 금방 귀찮아지고 오타도 잦아진다. **`make`**는 `Makefile`에 적어 둔 **의존성 규칙**과 파일의 **수정 시각(mtime)**을 대조해, **바뀐 파일과 관련된 대상만 골라서 다시 빌드(증분 빌드)**해 준다.

```make
target: dependency1 dependency2
	recipe_command
```

> **주의**: `recipe_command` 앞은 반드시 스페이스 4칸이 아니라 **진짜 탭(`Tab`) 문자**여야 한다. 공백으로 들여쓰면 `missing separator` 오류가 뜨며 꼼짝도 안 하니, 에디터에서 스페이스 자동 치환 설정이 켜져 있다면 조심해야 한다.

```make
CC     = gcc
CFLAGS = -Wall -Wextra -g
TARGET = app
OBJS   = main.o message.o

.PHONY: all clean

all: $(TARGET)

$(TARGET): $(OBJS)
	$(CC) $(CFLAGS) $(OBJS) -o $(TARGET)

main.o: main.c message.h
	$(CC) $(CFLAGS) -c main.c -o main.o

message.o: message.c message.h
	$(CC) $(CFLAGS) -c message.c -o message.o

clean:
	rm -f $(TARGET) $(OBJS)
```

이렇게 짜 두면 빌드 흐름이 단순해진다.
1. 처음 `make`를 치면 `main.o`, `message.o`, `app`을 차례로 만든다.
2. 이후 `message.c`만 수정하고 다시 `make`를 실행하면 `main.o`는 건드리지 않고 `message.o`만 새로 컴파일한 뒤 `app`을 다시 링크한다.
3. `message.h`를 수정하면 헤더에 의존하는 `main.o`와 `message.o`가 둘 다 다시 빌드된다.
4. `.PHONY: all clean`을 적어 두면 디렉터리에 `clean`이라는 이름의 파일이 생겨도 `make clean`이 정상 실행된다.

---

## 5. 빌드 전 챙겨 두는 기본 루틴

1. `pwd`와 `ls`로 지금 서 있는 디렉터리와 파일 구성부터 확인한다.
2. `-Wall -Wextra`는 기본값처럼 켜 둔다. 컴파일러 경고를 무시하면 나중에 런타임에서 훨씬 비싼 대가를 치른다.
3. 에러가 나면 컴파일 단계인지 링크 단계인지 먼저 가른다.
4. 실행 후에는 `./program` 출력뿐 아니라 필요 시 `echo $?`로 종료 상태 코드도 확인해 본다.
5. 파일이 둘 이상이면 망설이지 말고 `Makefile`을 만들어 둔다.

---

### 관련 문서
- 이전: [셸, UNIX 파일 시스템, 파일 권한과 vi 편집기](./shell-filesystem-and-permissions.md)
- 다음: [운영체제 자원 관리, 동시성, 인터럽트와 시그널](../02-os-concurrency-and-safety/os-resources-concurrency-and-interrupts.md)
- 실행 파일이 프로세스가 되는 과정: [Program, Process와 Thread](../03-processes-and-control/programs-processes-and-threads.md)
- 실습 기록: [리눅스 C 개발 환경 구축과 분할 컴파일 실습 (HW1, EX)](../99-labs-and-assignments/linux-c-setup-and-compilation.md)

[← 이전: 셸과 파일 권한](./shell-filesystem-and-permissions.md) · [US6B 목차](../README.md) · [다음: OS 자원과 인터럽트·시그널 →](../02-os-concurrency-and-safety/os-resources-concurrency-and-interrupts.md)
