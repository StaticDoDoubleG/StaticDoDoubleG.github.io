---
title: UNIX 저수준 I/O와 커널 파일 테이블
description: Device-independent I/O 5종과 /dev·/proc 특수 파일, ssize_t vs size_t, readline(EINVAL 규칙), Echo I/II/III·r_read/r_write·readblock, open 플래그(O_NOCTTY)·심볼릭 권한 상수·umask, lseek 부호 있는 이동, r_close와 close/EINTR, stderr 무버퍼링(bufferout/bufferinout)·fork 버퍼링, 3단 커널 테이블과 dup2·Filters
course: US6B
theme: 04-unix-io
order: 7
tags: [UNIX-IO, File-Descriptor, open, read, write, readline, readblock, lseek, umask, stdio, dup2, Filters]
---

# UNIX 저수준 I/O와 커널 파일 테이블

UNIX를 이야기할 때 빠지지 않는 문장이 **"모든 것은 파일이다(Everything is a file)"**이다. 처음엔 그럴듯한 구호처럼 들리지만, 실제로 코드를 짜다 보면 디스크 파일(`B_0, B_1, ..., B_{m-1}`의 바이트 나열)이든 터미널이든 파이프든 소켓이든 전부 정수 **파일 디스크립터(File Descriptor)** 하나와 같은 시스템 콜로 다뤄진다. 반대로 이 추상화 아래에 있는 커널 3단 테이블과 버퍼링 계층을 모르고 넘어가면, `read()`가 왜 적게 읽는지, `fork()` 뒤에 왜 파일 위치가 공유되는지, `printf`와 `fprintf(stderr, ...)`의 출력 순서가 왜 뒤집히는지 감이 안 잡힌다. 저수준 UNIX I/O의 구조를 하나씩 짚어 보았다.

![UNIX I/O 3단 커널 파일 테이블과 dup2 리다이렉션](../assets/unix-io-kernel-tables.svg)

---

## 1. 장치 독립 I/O 5종과 특수 파일(`/dev`, `/proc`)

하드웨어 장치마다 생김새와 제어 방식은 제각각이다. 그 세부 구현은 커널 안의 **장치 드라이버(Device Driver)**가 떠안고(무단 접근도 막아 준다), 사용자 프로그램 앞에는 **장치 독립적인(Device-independent) 5종 시스템 콜**만 내어 놓는다. 디스크 파티션(`/dev/sda2`), 터미널(`/dev/tty2`), 커널 메모리 이미지(`/dev/kmem`) 같은 `/dev` 아래 장치 특수 파일이나 커널 내부 정보를 노출하는 `/proc` 가상 파일 시스템도 경로명으로 열고 읽는다.

| 장치 독립 I/O 5종 | 역할 |
|---|---|
| `open` | 파일 또는 장치 접근을 시작하고 파일 디스크립터(정수) 반환 |
| `close` | 파일 디스크립터 해제 |
| `read` | 대상에서 사용자 버퍼로 바이트 읽기 |
| `write` | 사용자 버퍼의 바이트를 대상으로 쓰기 |
| `ioctl` | 장치별 특수 제어 요청 (터미널 속성 제어 등) |

> 참고로 임의 위치로 이동하는 `lseek()`는 일반 파일에는 자주 쓰지만 파이프나 터미널 같은 순차 장치에서는 동작하지 않으므로 위 5종 장치 독립 인터페이스에는 포함되지 않는다.

셸에서 시작한 프로세스는 기본적으로 세 표준 디스크립터를 물려받는다. `0`, `1`, `2` 숫자를 생으로 적기보다 `<unistd.h>` 매크로를 쓰는 편이 의도가 분명하고, 특히 오류 출력 통로인 **`STDERR_FILENO`는 프로그램에서 절대 닫아서는 안 된다**.

| 상수 이름 | 번호 | 의미 |
|---|---|---|
| `STDIN_FILENO` | `0` | Standard Input (표준 입력) |
| `STDOUT_FILENO` | `1` | Standard Output (표준 출력) |
| `STDERR_FILENO` | `2` | Standard Error (표준 오류 출력 — 닫지 말 것) |

---

## 2. `read`, `write`, `readline()`, 그리고 `Echo I/II/III` → `readblock()`

### 2.1 `ssize_t`와 `size_t`가 굳이 나뉘어 있는 이유
```c
#include <unistd.h>
ssize_t read(int fd, void *buf, size_t nbyte);
ssize_t write(int fd, const void *buf, size_t nbyte);
```
요청할 바이트 수 `nbyte`는 음수일 리 없으니 **부호 없는 `size_t`**지만, 반환값은 오류 때 **`-1`**을 돌려줘야 하므로 **부호 있는 `ssize_t`**를 쓴다.
- **반환값**: 양수(실제 처리 바이트 수 — 요청보다 적은 **부분 읽기/쓰기**도 엄연히 정상이다), `0`(`read`에서 EOF — 키보드에서는 `Ctrl+D`), `-1`(오류, `errno` 설정).
- **포인터만 선언하고 넘기는 실수**: `char *buffer; read(STDIN_FILENO, buffer, 100);`은 컴파일이 통과될 수도 있지만 실제 저장 공간이 없으므로 실행하자마자 `SIGSEGV`로 뻗는다.

### 2.2 `readline()` 구현과 5가지 분기 (`Readline.c`)

`read()`는 줄(`\n`)이라는 개념을 전혀 모른다. 그래서 1바이트씩 읽으며 개행을 찾는 `readline()`을 직접 짜 보게 되는데, 여기서 끝부분 예외 처리를 어떻게 잡느냐가 핵심이다. 아래 구현은 개행 없이 EOF에 걸리거나 버퍼가 가득 찰 때를 모두 **`EINVAL` 오류**로 엄격히 판정한다.

```c
/* Readline.c: 개행('\n')이 없는 비완전 줄 및 버퍼 초과는 EINVAL 오류 처리 */
int readline(int fd, char *buf, int nbytes) {
    int numread = 0;
    int returnval;

    while (numread < nbytes - 1) {
        returnval = read(fd, buf + numread, 1);
        if ((returnval == -1) && (errno == EINTR))
            continue;                           /* 시그널 중단 시 재시도 */
        if ((returnval == 0) && (numread == 0))
            return 0;                           /* 1바이트도 못 읽고 EOF -> 정상 종료 */
        if (returnval == 0)
            break;                              /* 일부 읽은 뒤 '\n' 없이 EOF -> 아래 EINVAL */
        if (returnval == -1)
            return -1;                          /* 실제 read 오류 */
        numread++;
        if (buf[numread - 1] == '\n') {
            buf[numread] = '\0';                /* '\0' 종료 후 읽은 바이트 수 반환 */
            return numread;
        }
    }
    errno = EINVAL;
    return -1;                                  /* '\n' 없이 EOF 도달 또는 버퍼 가득 참 -> 오류 */
}
```

| 상황 | `Readline.c` 반환값 |
|---|---|
| 1. 개행(`\n`)을 만난 경우 | `\0` 추가 후 읽은 바이트 수(`numread`) 반환 |
| 2. 아무 바이트도 읽지 않고 EOF | `0` 반환 (정상 EOF) |
| 3. 일부 바이트를 읽은 뒤 `\n` 없이 EOF | **`-1` 반환 (`errno = EINVAL`)** |
| 4. `read()` 자체가 실패 (`EINTR` 제외) | `-1` 반환 (해당 `errno` 유지) |
| 5. `nbytes - 1` 바이트를 채울 때까지 `\n` 없음 | **`-1` 반환 (`errno = EINVAL`)** |

### 2.3 복사 루프의 진화 (`Echo I / II / III`)와 `readblock()`

단순히 읽어서 그대로 쓰는 복사 루프도 처음에 대충 짜면 구멍이 뚫린다. 단계별로 고쳐 나가는 흐름을 보면 무엇이 빠지기 쉬운지 바로 드러난다.
- **Echo I (버그)**: `write(STDOUT_FILENO, buf, BLKSIZE)` — 실제로는 10바이트 읽었는데 버퍼 전체(`BLKSIZE`)를 써 버려서 뒤쪽에 쓰레기 문자가 줄줄 딸려 나온다.
- **Echo II (아직 부족)**: `write(STDOUT_FILENO, buf, bytesread)` — 쓰레기는 안 나오지만 부분 쓰기(Short Write)나 `EINTR` 중단에 무력하다.
- **Echo III (`copyfile.c`)**: `EINTR` 재시도와 함께 진행 포인터 `bp`를 앞으로 밀며 `bytesread`가 `0`이 될 때까지 끝까지 써 낸다.

```c
/* copyfile.c 핵심 루프: EINTR + 부분 쓰기(bp 전진) 처리 */
int copyfile(int fromfd, int tofd) {
    char *bp;
    char buf[BLKSIZE];
    int bytesread, byteswritten, totalbytes = 0;

    for (;;) {
        while (((bytesread = read(fromfd, buf, BLKSIZE)) == -1) && (errno == EINTR)) ;
        if (bytesread <= 0) break;             /* EOF(0) 또는 실제 오류(-1) */
        bp = buf;
        while (bytesread > 0) {
            while (((byteswritten = write(tofd, bp, bytesread)) == -1) && (errno == EINTR)) ;
            if (byteswritten < 0) break;
            totalbytes += byteswritten;
            bytesread -= byteswritten;
            bp += byteswritten;                /* 남은 데이터의 시작 위치로 포인터 전진 */
        }
        if (byteswritten == -1) break;
    }
    return totalbytes;
}
```

매번 이 중첩 루프를 복붙하기는 번거로우니, 보통 `EINTR` 처리를 감싼 `r_read()`/`r_write()`, 파이프 원자적 쓰기 한계(`PIPE_BUF`) 단위로 한 덩어리를 옮기는 `readwrite(fromfd, tofd)` 같은 재시작 래퍼를 만들어 쓴다. 만약 부분 읽기 없이 **정확히 `size`바이트가 다 모일 때까지** 읽어야 한다면 `readblock(int fd, void *buf, size_t size)` 패턴으로 루프를 감싸 주면 된다(즉시 EOF면 `0`, 다 읽으면 `size`, 중간에 끊기거나 오류면 `-1`).

---

## 3. `open`, 권한 상수, `umask`, `lseek`, `close`

### 3.1 `open()` 플래그와 `<sys/stat.h>` 심볼릭 권한 상수
```c
#include <fcntl.h>
#include <sys/stat.h>

int open(const char *path, int oflag);                /* 기존 파일 열기 */
int open(const char *path, int oflag, mode_t mode);   /* O_CREAT 포함 시 필수 */
```

| 플래그 | 역할 |
|---|---|
| `O_RDONLY` / `O_WRONLY` / `O_RDWR` | 읽기 전용 / 쓰기 전용 / 읽기·쓰기 (셋 중 하나 필수) |
| `O_CREAT` | 없으면 생성 (`mode` 인자 필수; 단, `O_TRUNC` 없이 기존 파일을 열면 오프셋 0에서 덮어쓰되 기존 뒷부분은 남는다) |
| `O_TRUNC` | 기존 일반 파일 내용을 길이 `0`으로 절삭 (실수로 붙이면 파일이 바로 비워지므로 주의) |
| `O_APPEND` | 매 `write()`마다 커널이 원자적으로 파일 끝에 이어 쓰기 |
| `O_EXCL` | `O_CREAT`와 함께 사용해 이미 존재하면 생성 실패(`EEXIST`) |
| `O_NOCTTY` | 터미널 장치를 열더라도 현재 프로세스의 제어 터미널로 할당하지 않음 |

권한을 `0666` 같은 8진수 숫자로 쓸 수도 있지만, `<sys/stat.h>`의 심볼릭 상수를 조합하면 의도가 훨씬 잘 읽힌다.
- **소유자(User)**: `S_IRUSR`, `S_IWUSR`, `S_IXUSR`, `S_IRWXU`(rwx 일괄)
- **그룹(Group)**: `S_IRGRP`, `S_IWGRP`, `S_IXGRP`, `S_IRWXG`
- **기타(Others)**: `S_IROTH`, `S_IWOTH`, `S_IXOTH`, `S_IRWXO`
- **특수 실행 비트**: `S_ISUID`(Set-User-ID), `S_ISGID`(Set-Group-ID)

### 3.2 `umask`: 요청한 권한이 그대로 안 나오는 이유
`open(..., O_CREAT, 0666)`을 불렀는데 막상 `ls -l`을 찍어 보면 `0644`로 만들어져 있다. 프로세스의 **`umask`**가 금지 비트를 자동으로 깎아내기 때문이다(`mode & ~umask`).
```text
요청 권한 (mode): 0666  (S_IRUSR|S_IWUSR|S_IRGRP|S_IWGRP|S_IROTH|S_IWOTH)
프로세스 umask:   0022
─────────────────────────────────────────────────────────────────────────
실제 권한:        0644  (rw-r--r--)
```

### 3.3 `lseek()`와 부호 있는 상대 이동
```c
#include <sys/types.h>
#include <unistd.h>
off_t lseek(int filedes, off_t offset, int start_flag);  /* 새 오프셋 반환, 실패 시 (off_t)-1 */
```
`offset`은 **부호 있는 정수(`off_t`)**라서 앞뒤로 자유롭게 옮겨 다닐 수 있다.
- `lseek(fd, (off_t)0, SEEK_SET)` — 파일 시작으로 이동
- `lseek(fd, (off_t)-100, SEEK_CUR)` — 현재 위치에서 **100바이트 뒤로** 이동
- `lseek(fd, (off_t)200, SEEK_CUR)` — 현재 위치에서 200바이트 앞으로 이동
- `lseek(fd, (off_t)100, SEEK_END)` — 파일 끝에서 100바이트 너머로 이동 (여기 쓰면 중간에 빈 공간 Hole이 생겨 희소 파일이 된다)

파이프·터미널·소켓에서는 `lseek()`가 `-1`(`ESPIPE`)로 실패한다. 여러 흐름이 같은 파일을 동시에 읽을 때 오프셋을 건드리지 않고 지정 위치에서 원자적으로 읽으려면 `pread(fd, buf, count, offset)`을 쓰는 편이 낫다.

### 3.4 `close()`와 `EINTR` — `r_close()` vs 현대 Linux 주의점
프로세스가 끝나면 OS가 열린 FD를 알아서 닫아 주긴 하지만, 오래 도는 프로그램에서 `close()`를 빼먹으면 금방 FD 한도(`EMFILE`)에 부딪힌다.
- **재시작 래퍼 (`r_close`)**: 전통적인 POSIX 패턴에서는 시그널 중단(`EINTR`)에 대비해 `while ((retval = close(fd)) == -1 && errno == EINTR);`로 재시도한다.
- **현대 Linux 멀티스레드 주의**: Linux 커널은 `close()`가 `EINTR`을 돌려주더라도 이미 FD 번호를 해제했을 수 있다. 멀티스레드에서 `close()`를 다시 부르면 그 짧은 찰나에 다른 스레드가 재사용한 새 FD를 엉뚱하게 닫아 버릴 위험이 있어, 현대 Linux에서는 재시도하지 않는 편이 권장된다.

---

## 4. `FILE *` 버퍼링 3모드와 `fork()`·`stderr`의 함정

저수준 `fd` 위에 사용자 공간 버퍼를 얹은 것이 C 표준 입출력(`FILE *`, `stdio`)이다. 작은 입출력을 매번 시스템 콜로 보내지 않고 모아서 처리해 주니 빠르지만, 버퍼링 정책을 모르고 쓰면 출력 순서가 뒤죽박죽이 된다.

| 스트림 / 계층 | 기본 버퍼링 정책 | 특징 |
|---|---|---|
| **저수준 `int fd`** | 사용자 공간 버퍼 없음 | 호출마다 시스템 콜, `dup2`·파이프·시그널 핸들러에 필수 |
| **`stdout` (터미널 연결)** | **줄 버퍼링 (Line-buffered)** | `\n`을 만나거나 버퍼가 차거나 `stdin`에서 입력 대기(`scanf`) 시 flush |
| **`stdout` (파일·파이프 연결)** | **완전 버퍼링 (Full-buffered)** | 버퍼(4~8 KB)가 가득 차거나 `fflush`/`fclose`/`exit` 시 flush |
| **`stderr`** | **무버퍼링 (Unbuffered)** | 오류 메시지가 즉시 출력되도록 버퍼 없이 바로 커널로 전달 |

### 버퍼링과 상속 동작을 확인하는 사례 3가지

1. **`stderr`가 먼저 출력되는 역전 (`bufferout.c` / `bufferinout.c`)**:
   - `fprintf(stdout, "a"); fprintf(stderr, "a has been written\n"); fprintf(stdout, "b"); fprintf(stderr, "b has been written\n"); fprintf(stdout, "\n");`를 실행하면 `stderr` 두 줄이 먼저 출력되고 맨 마지막에 `ab`가 나온다. (`stdout`이 `\n`을 만날 때까지 버퍼에 쥐고 있었기 때문이다.)
   - 반대로 중간에 `scanf()`를 넣은 `bufferinout.c`에서는 터미널 입력을 기다리기 직전에 `stdout` 버퍼가 자동 flush되어 `"a"`가 먼저 나온다.
2. **`printf` 뒤에 `fork()` 했을 때 두 번 출력되는 현상**:
   - `printf("This is my output."); fork();` — 끝에 `\n`이 없어 버퍼에 남아 있던 문자열이 `fork()`로 자식에게 복제되고, 부모와 자식이 종료 시 각각 flush하면서 **두 번 출력**된다.
   - `printf("This is my output.\n"); fork();` — 터미널에서는 `\n`에서 이미 비워져 한 번만 나온다(출력을 파일로 리다이렉션하면 완전 버퍼링으로 바뀌므로 `fork()` 전에 `fflush(stdout)`을 호출하는 편이 안전하다).
3. **`open` 후 `fork` vs `fork` 후 `open` (`my.dat = "ab"`)**:
   - **`open` → `fork`**: 부모와 자식이 **같은 시스템 파일 테이블 엔트리(공유 오프셋)**를 가리키므로 각각 1바이트씩 읽으면 한쪽은 `'a'`, 다른 쪽은 `'b'`를 가져간다.
   - **`fork` → `open`**: 각자 `open()`을 불러 **서로 다른 시스템 파일 테이블 엔트리(독립 오프셋)**가 생기므로 둘 다 `'a'`를 읽는다.

---

## 5. 3단 커널 파일 테이블, `dup2()` 리다이렉션과 UNIX Filters

지금까지 본 현상들은 커널의 3단 테이블 구조 하나로 설명된다.
1. **프로세스별 FD 테이블**: 각 프로세스마다 독립 보유 (`0`, `1`, `2`, `3`, ...).
2. **시스템 파일 테이블 (System File Table)**: `open()` 호출당 엔트리 1개 생성. 상태 플래그, **File Offset**, 참조 횟수(`refcnt`), Inode 포인터 저장.
3. **메모리 Inode 테이블 (In-Memory Inode Table)**: 실제 파일당 1개. 메타데이터와 참조 횟수 유지(`close`로 참조가 `0`이 되면 메모리 테이블에서 제거).

> **잠깐: 왜 File Offset은 Inode 테이블이 아니라 시스템 파일 테이블에 있을까?**  
> 만약 오프셋을 메모리 Inode 테이블에 두었다면, 서로 무관한 두 프로세스가 같은 파일을 각자 `open()`해서 읽고 써도 Inode가 하나뿐이니 오프셋이 강제로 섞여 버린다. 오프셋을 시스템 파일 테이블에 떼어 놓았기 때문에 독립 `open()`은 독립 오프셋을, `fork()`/`dup2()`는 공유 오프셋을 양립시킬 수 있다.

### `dup2()` 출력 리다이렉션과 UNIX Filters

```c
#include <fcntl.h>
#include <stdio.h>
#include <unistd.h>

/* int dup2(int fildes, int fildes2); — 성공 시 fildes2, 실패 시 -1 */
int main(void) {
    int fd = open("my.file", O_WRONLY | O_CREAT | O_APPEND, 0666);
    if (fd == -1) { perror("open"); return 1; }

    /* 1) 기존 fd 1(터미널)을 원자적으로 닫고 fd 포인터를 fd 1로 복사 (refcnt: 1 -> 2) */
    if (dup2(fd, STDOUT_FILENO) == -1) { perror("dup2"); close(fd); return 1; }

    /* 2) 원래 fd 제거 (refcnt: 2 -> 1). fd 1이 계속 붙잡고 있으므로 my.file은 열려 있음 */
    close(fd);

    /* 3) 프로그램은 STDOUT_FILENO에 쓰지만 실제 목적지는 my.file */
    write(STDOUT_FILENO, "OK\n", 3);
    return 0;
}
```

`close(fd)`를 했는데도 파일이 안 닫히는 이유가 바로 `refcnt`가 `2 → 1`로 줄었을 뿐 `0`이 아니기 때문이다. 셸에서 `cmd > out.txt`를 실행할 때 자식 프로세스가 `exec()` 직전에 해 주는 일이 딱 저 세 줄이다.

이 리다이렉션과 파이프 구조 위에서 동작하는 도구들이 **UNIX 필터(Filters)**다. `head`, `tail`, `more`, `sort`, `grep`, `awk`, 파일 인자 없는 `cat`처럼 `stdin`에서 입력을 받아 변환한 뒤 `stdout`으로 출력하는 단순한 프로그램들을 조합해 복잡한 처리를 구성할 수 있다.

---

### 관련 문서
- 이전: [UNIX 프로세스 제어: fork, wait, exec](../03-processes-and-control/unix-process-control.md)
- 다음: [파일 시스템, 디렉터리, Inode와 링크(Hard vs Symbolic)](../05-files-and-directories/files-directories-and-links.md)
- `pread()`·`pipe()`·`fflush()` 실전 적용: [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](../99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)
- 셸 리다이렉션·권한 기초: [셸, UNIX 파일 시스템, 파일 권한과 vi 편집기](../01-linux-environment/shell-filesystem-and-permissions.md)

[← 이전: UNIX 프로세스 제어](../03-processes-and-control/unix-process-control.md) · [US6B 목차](../README.md) · [다음: 파일 시스템과 링크 →](../05-files-and-directories/files-directories-and-links.md)
