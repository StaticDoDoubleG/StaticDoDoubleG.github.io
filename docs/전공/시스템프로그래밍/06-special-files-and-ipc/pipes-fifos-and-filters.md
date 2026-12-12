---
title: UNIX 특수 파일: Pipe와 FIFO(Named Pipe)
description: 동일 머신 프로세스 간 통신(IPC)을 위한 익명 파이프(pipe)와 단일·부모자식 예제(Rex Morgan MD, parentwritepipe.c), 블로킹 read의 3가지 규칙과 부분 읽기 함정, 파일 시스템에 영속되는 Named Pipe(mkfifo/unlink)와 EEXIST·EINTR·r_write/r_read 실전 구현
course: US6B
theme: 06-special-files-and-ipc
order: 9
tags: [UNIX, Special-Files, IPC, Pipe, FIFO, mkfifo, Blocking-IO]
---

# UNIX 특수 파일: Pipe와 FIFO(Named Pipe)

`fork()`로 자식 프로세스를 하나 띄우고 나면 금방 현실적인 벽에 부딪힌다. 부모와 자식은 가상 주소 공간이 따로 놀기 때문에, 자식이 계산해서 변수에 값을 담아 놓아도 부모 쪽에서는 그 값을 볼 방법이 없다. 같은 머신 위의 프로세스들이 가볍게 데이터를 주고받을 수 있는 **UNIX 특수 파일(Special Files)**이 **익명 파이프(Pipe)**와 **이름 있는 파이프(FIFO)**다. 파일 추상화 위에 얹혀 있어서 기존에 쓰던 `read()`와 `write()`를 그대로 쓸 수 있다. 두 메커니즘의 동작 방식과 부딪히기 쉬운 함정들을 정리해 보았다.

![Unnamed Pipe와 Named Pipe(FIFO) 비교 구조](../assets/pipe-and-fifo-ipc.svg)

---

## 1. 익명 파이프 (Unnamed Pipe)

**파이프(Pipe)**는 커널 안의 버퍼를 통해 바이트를 선입선출(**FIFO**) 순서로 흘려보내는 단방향 통신 통로다.

```c
#include <unistd.h>

int pipe(int fd[2]);   /* 성공: 0, 실패: -1 (errno 설정) */
```

- `pipe(fd)`를 부르면 파이프를 **만듦과 동시에 열어** 파일 디스크립터 두 개를 채워 준다.
  - **`fd[0]`**: 읽기 전용 끝 (Read End)
  - **`fd[1]`**: 쓰기 전용 끝 (Write End)
- **주의**: 반대로 `fd[0]`에 `write()`하거나 `fd[1]`에서 `read()`하는 건 POSIX에서 정의되지 않은 동작(UB)이다.

### 1.1 익명 파이프의 성격 세 가지
1. **외부 이름 없음**: 디렉터리에서 `ls`를 쳐도 보이지 않는다.
2. **임시 수명**: 파이프를 잡고 있는 모든 프로세스가 FD를 닫거나 종료되면 커널이 회수한다.
3. **혈연 관계 한정**: 파일 이름이 없으니 파이프를 만든 프로세스와 `fork()`로 FD 테이블을 물려받은 **자손 프로세스들끼리만** 쓸 수 있다.

### 1.2 블로킹 `read()`의 3가지 규칙 (그리고 커서가 하염없이 멈추는 이유)

파이프 코드를 처음 짜면 꼭 한 번 겪는 증상이 있다. 자식은 다 끝났는데 부모의 `read()`가 끝나지 않고 터미널 커서만 하염없이 깜빡이는 상황이다. 기본 블로킹 I/O 기준 `read()`의 동작 규칙 세 가지를 보면 원인이 바로 보인다.

| 파이프 버퍼 상태 | 쓰기 끝(`fd[1]`)을 연 프로세스 존재 여부 | `read()`의 동작 |
|---|---|---|
| **비어 있지 않음** | 무관 | 가용한 바이트를 **즉시 반환** (요청 크기보다 적은 부분 읽기 가능) |
| **비어 있음** | **1개 이상 존재** | 데이터가 들어오거나 모든 쓰기 끝이 닫힐 때까지 **블록(대기)** |
| **비어 있음** | **모두 닫힘 (0개)** | 즉시 **`0` (EOF)** 반환 |

결국 읽는 쪽이 정상적으로 EOF(`0`)를 받으려면 **부모와 자식 통틀어 쓰지 않는 `fd[1]`을 빠짐없이 `close()`해야 한다**. 읽는 프로세스 본인이 상속받은 `fd[1]`을 열어 둔 채로 `read()`에 들어가면, 커널 입장에서는 "아직 쓸 수 있는 놈이 하나 남아 있네?" 하고 영원히 기다려 버리기 때문이다.

### 1.3 단일 프로세스 파이프 동작 확인 (`"Rex Morgan MD"`)

혼자 쓰고 혼자 읽는 단일 프로세스 파이프는 물론 실전 IPC 용도는 아니다. 다만 `write()`가 받은 `fd`를 보고 OS가 디스크 대신 **커널 파이프 버퍼**에 바이트를 쌓았다가 `read()`로 돌려준다는 원리와, `read()`가 `'\0'`을 알아서 붙여 주지 않으므로 직접 끝맺음을 해야 한다는 감각을 확인하기에는 딱 좋다.

```c
int pipefd[2], i;
char s[1000];
const char *s2 = "Rex Morgan MD";

if (pipe(pipefd) < 0) { perror("pipe"); return 1; }
write(pipefd[1], s2, strlen(s2));
i = read(pipefd[0], s, sizeof s - 1);
if (i >= 0) {
    s[i] = '\0';   /* read()는 '\0'을 자동 추가하지 않으므로 직접 종료 */
    printf("Read %d bytes from the pipe: '%s'\n", i, s);
}
```

---

## 2. `pipe()` + `fork()` 부모·자식 통신과 부분 읽기 함정 (`parentwritepipe.c`)

실제로 프로세스 간 통신을 하려면 반드시 **`pipe()` 먼저 호출 → 그다음 `fork()` 호출** 순서를 지켜야 한다(반대로 `fork()` 뒤에 `pipe()`를 부르면 부모와 자식이 각자 남남인 파이프를 따로 갖게 된다). 아래 `parentwritepipe.c`는 부모가 쓴 문자열을 자식이 읽는 최소 형태다.

```c
#include <stdio.h>
#include <string.h>
#include <sys/types.h>
#include <unistd.h>

#define BUFSIZE 10

int main(void) {
    char bufin[BUFSIZE] = "empty";
    char bufout[] = "hello";
    ssize_t bytesin = (ssize_t)strlen(bufin);   /* fork() 전 초기 길이 5 설정 */
    int fd[2];

    if (pipe(fd) == -1) { perror("pipe"); return 1; }

    pid_t childpid = fork();
    if (childpid == -1) { perror("fork"); return 1; }

    if (childpid > 0) {                         /* 부모: 파이프에 쓰기 */
        write(fd[1], bufout, strlen(bufout));
    } else {                                    /* 자식: 파이프에서 읽기 */
        bytesin = read(fd[0], bufin, BUFSIZE);
    }

    /* 부모와 자식 모두 출력: 부모 bufin은 "empty", 자식은 보통 "hello" */
    fprintf(stderr, "[%ld]:my bufin is {%.*s}, my bufout is {%s}\n",
            (long)getpid(), (int)(bytesin > 0 ? bytesin : 0), bufin, bufout);
    return 0;
}
```

*(오래 돌거나 반복 읽기를 하는 실제 프로그램에서는 부모에서 `close(fd[0])`, 자식에서 `close(fd[1])`을 꼭 챙겨야 한다.)*

### 여기서 짚고 넘어가야 할 두 가지 질문

1. **"자식이 부모보다 먼저 스케줄링돼서 `read()`부터 치면 빈 버퍼를 읽고 끝나 버리지 않을까?"**
   - 다행히 아니다. 부모 쪽에 쓰기 끝 `fd[1]`이 열려 있으므로 자식의 `read()`는 부모가 `"hello"`를 쓸 때까지 **알아서 블록 대기**한다.
2. **"그렇다면 자식이 `read()` 한 번으로 `"hello"` 5바이트를 무조건 통째로 읽는다고 믿어도 될까?"**
   - **그건 보장되지 않는다.** 파이프는 메시지 경계가 없는 단순 바이트 스트림이라 `read()`는 최소 1바이트만 들어와도 바로 성공 반환할 수 있다. 만약 첫 `read()`가 3바이트(`"hel"`)만 들고 오면 기존 `bufin`의 `"empty"` 앞 3글자만 덮여서 배열에는 `"helty"`가 남는다(`%.*s`로 `bytesin` 길이만 잘라 찍거나, 고정 크기 프로토콜이라면 원하는 바이트가 다 모일 때까지 반복 `read()`해야 안전하다).

> 여러 자식이 하나의 파이프에 동시에 `write()`할 때의 `PIPE_BUF`(4096바이트) 원자적 쓰기 보장과 부모의 `wait()` + `read()` 집계는 [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](../99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)에서 실제 코드와 실행 결과까지 함께 정리해 두었다.

---

## 3. 남남인 프로세스끼리 통신하려면: FIFO (`mkfifo` / `unlink`)

익명 파이프는 `fork()`로 엮인 가족끼리만 쓸 수 있다는 제약이 있다. 서로 아예 따로 실행된 무관한 프로세스끼리 파이프처럼 통신하고 싶을 때 꺼내 드는 도구가 **FIFO (Named Pipe)**다. 파일 시스템에 진짜 이름과 권한(`ls -l`에서 맨 앞 글자가 **`p`**, 예: `prw-r--r--`)을 가진 특수 파일로 남기 때문에 경로명만 알면 누구나 `open()`해서 붙을 수 있다.

```c
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

#define FIFO_PERMS (S_IRUSR | S_IWUSR | S_IRGRP | S_IROTH)  /* 0644: 소유자 rw, 나머지 r */

/* 생성 (셸: mkfifo myfifo) — 파일만 만들 뿐 아직 열지 않는다 */
if (mkfifo("myfifo", FIFO_PERMS) == -1)
    perror("Failed to create myfifo");

/* 삭제 (셸: rm myfifo) */
if (unlink("myfifo") == -1)
    perror("Failed to remove myfifo");
```

| 비교 항목 | 익명 파이프 (`pipe`) | FIFO / Named Pipe (`mkfifo`) |
|---|---|---|
| **파일 시스템 표시** | 없음 (`ls`에 안 보임) | 있음 (`prw-r--r--`, `ls`에 표시) |
| **통신 가능 대상** | 공통 조상을 가진 혈연 프로세스 | 접근 권한이 있는 **모든 프로세스** |
| **생성과 열기** | `pipe()` 1회 호출로 생성 + 열기 동시 수행 | `mkfifo()`로 생성만 수행 → 각 프로세스가 **`open()` 별도 호출** |
| **수명** | 마지막 FD가 닫히면 자동 소멸 | 프로세스 종료 후에도 **파일 시스템에 영속** (`unlink`/`rm` 전까지 유지) |

---

## 4. FIFO 실전 패턴과 `EEXIST` 처리 (`parentchildfifo.c`)

`parentchildfifo.c`와 `dofifochild`/`dofifoparent` 패턴에는 FIFO를 실제로 굴릴 때 꼭 챙겨야 하는 관용구 세 가지가 들어 있다.

1. **`mkfifo()`의 `EEXIST` 허용**: 앞서 실행한 뒤 `myfifo`가 디렉터리에 그대로 남아 있으면 두 번째 실행 때 `mkfifo()`가 `-1`(`errno == EEXIST`)을 뱉는다. 기존 FIFO를 그대로 재사용하려면 `errno != EEXIST`인 경우만 진짜 오류로 걸러 낸다.
2. **`open()`의 블로킹 랑데부와 `EINTR` 재시도**: FIFO는 읽기 쪽(`O_RDONLY`)과 쓰기 쪽(`O_WRONLY`)이 **양쪽 다 `open()`할 때까지 서로 기다리며 블록**된다. 기다리다 시그널을 맞을 수 있으니 `EINTR` 재시도 루프로 감싸 둔다.
3. **`snprintf()` + `'\0'` 포함 전송 + `r_write()`/`r_read()`**: `snprintf()`는 버퍼를 넘기지 않고 끝에 `'\0'`을 붙여 주며, `strlen(buf) + 1`바이트를 `EINTR` 안전 래퍼 `r_write()`로 보내고 반대편이 `r_read()`로 받아 낸다.

```c
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>
#include "restart.h"   /* EINTR 재시작 라이브러리: r_read(), r_write() */

#define BUFSIZE    256
#define FIFO_PERM  (S_IRUSR | S_IWUSR)
#define FIFO_MODES O_RDONLY

static int dofifochild(const char *fifoname, const char *idstring) {
    char buf[BUFSIZE];
    int fd;

    fprintf(stderr, "[%ld]:about to open FIFO %s...\n", (long)getpid(), fifoname);
    while (((fd = open(fifoname, O_WRONLY)) == -1) && (errno == EINTR)) ;
    if (fd == -1) { perror("child open fifo"); return 1; }

    int rval = snprintf(buf, sizeof buf, "[%ld]:%s\n", (long)getpid(), idstring);
    if (rval < 0) return 1;
    size_t strsize = strlen(buf) + 1;           /* '\0' 포함 */

    fprintf(stderr, "[%ld]:about to write...\n", (long)getpid());
    ssize_t w = r_write(fd, buf, strsize);      /* EINTR·부분 쓰기 안전 래퍼 */
    fprintf(stderr, "[%ld]:finishing...\n", (long)getpid());
    close(fd);
    return (w != (ssize_t)strsize);
}

static int dofifoparent(const char *fifoname) {
    char buf[BUFSIZE];
    int fd;

    fprintf(stderr, "[%ld]:about to open FIFO %s...\n", (long)getpid(), fifoname);
    while (((fd = open(fifoname, FIFO_MODES)) == -1) && (errno == EINTR)) ;
    if (fd == -1) { perror("parent open fifo"); return 1; }

    fprintf(stderr, "[%ld]:about to read...\n", (long)getpid());
    ssize_t rval = r_read(fd, buf, sizeof buf); /* EINTR 안전 읽기 래퍼 */
    if (rval > 0)
        fprintf(stderr, "[%ld]:read %.*s\n", (long)getpid(), (int)rval, buf);
    fprintf(stderr, "[%ld]:finishing...\n", (long)getpid());
    close(fd);
    return 0;
}

int main(int argc, char *argv[]) {
    if (argc != 2) { fprintf(stderr, "Usage: %s fifoname\n", argv[0]); return 1; }
    if ((mkfifo(argv[1], FIFO_PERM) == -1) && (errno != EEXIST)) {
        perror("mkfifo");
        return 1;
    }

    pid_t childpid = fork();
    if (childpid == -1) { perror("fork"); return 1; }
    if (childpid == 0)  return dofifochild(argv[1], "this was written by the child");
    return dofifoparent(argv[1]);
}
```

실행이 끝난 뒤에도 `unlink()`를 따로 부르지 않으면 `myfifo`가 디렉터리에 그대로 남아 `ls`로 보이고 다음 실행에도 재사용된다. (반면 [Named Semaphore](../08-threads-and-synchronization/semaphores-and-critical-sections.md)는 POSIX가 디렉터리 표시 여부를 구현에 맡겨 두어서 Linux에서 일반 `ls /`를 쳐도 눈에 띄지 않는다는 점이 대조적이다.)

---

### 관련 문서
- 이전: [파일 시스템, 디렉터리, Inode와 링크(Hard vs Symbolic)](../05-files-and-directories/files-directories-and-links.md)
- 다음: [UNIX 시그널 심화: 마스크, sigaction, 대기 메커니즘과 AIO](../07-signals-and-timers/signals-masks-and-async-handling.md)
- `pipe()`·`PIPE_BUF`·`wait`/`read` 실전 적용: [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](../99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)

[← 이전: 파일 시스템과 링크](../05-files-and-directories/files-directories-and-links.md) · [US6B 목차](../README.md) · [다음: UNIX 시그널 심화 →](../07-signals-and-timers/signals-masks-and-async-handling.md)
