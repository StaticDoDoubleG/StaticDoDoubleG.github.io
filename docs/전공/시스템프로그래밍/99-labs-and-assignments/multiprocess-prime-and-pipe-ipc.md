---
title: 다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)
description: fork() Fan 구조와 stat()·pread() 바이트 경계 보정으로 대용량 텍스트 파일(numbers.txt)의 소수를 동시 탐색한 구현(HW2)과, 단일 pipe()·PIPE_BUF 원자적 쓰기·fflush 제어로 부모 프로세스가 전체 소수 개수를 집계하도록 확장한 구현(HW3) 및 실행 검증
course: US6B
theme: 99-labs-and-assignments
order: 902
tags: [Lab, HW2, HW3, fork, wait, stat, pread, pipe, PIPE_BUF, Concurrency, IPC]
---

# 다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)

[UNIX 프로세스 제어: fork, wait, exec](../03-processes-and-control/unix-process-control.md)와 [UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)의 시스템 콜을 조합해 대용량 텍스트 파일(`numbers.txt`, 3,459,206 바이트 · 정수 500,000개)을 다중 프로세스로 분할 처리한 두 과제(`HW2`, `HW3`)의 설계와 실행 결과를 정리해 보았다.

- **HW2**: 부모가 `fork()` Fan 구조로 $N$개의 자식 프로세스를 생성해 파일 범위를 균등 분할하고, 각 자식이 담당 구간의 소수 개수와 최댓값을 동시(Concurrent) 계산
- **HW3**: HW2를 확장해 단일 **`pipe()`**를 두고, 각 자식이 구한 소수 개수를 부모에게 전달해 부모가 전체 소수 총합(`39,159`)을 집계

![HW2와 HW3 다중 프로세스 분할 탐색 및 Pipe IPC 아키텍처](../assets/hw2-hw3-architecture.svg)

---

## 1. 핵심 설계 과제 4가지

### 1.1 숫자가 쪼개지지 않는 바이트 경계 보정 (`stat` + `adjust`)
`stat(path, &st)`로 파일 전체 크기 `size`를 얻어 `nb = size / n`으로 1차 등분하면, 경계 오프셋 `b = nb * idx`가 `"999979"` 같은 숫자 문자열의 **한가운데**에 떨어질 수 있다. 그대로 읽으면 앞 자식이 `"999"`를, 뒤 자식이 `"979"`를 각각 다른 수로 잘못 판별한다.

이를 막기 위해 인접한 두 바이트 `byte_at(fd, b - 1)`과 `byte_at(fd, b)`를 검사해 **둘 중 하나가 공백·탭·개행 구분자(`is_delim`)가 될 때까지 `b`를 오른쪽으로 전진**시키는 `adjust()` 함수를 정의했다.

```c
static int is_delim(char c) {
    return c == ' ' || c == '\t' || c == '\n' || c == '\r';
}

static int byte_at(int fd, off_t pos) {
    unsigned char c;
    if (pread(fd, &c, 1, pos) != 1) return -1;
    return c;
}

static off_t adjust(int fd, off_t b, off_t size) {
    if (b <= 0) return 0;
    if (b >= size) return size;
    while (b < size) {
        int prev = byte_at(fd, b - 1);
        int cur  = byte_at(fd, b);
        if (prev < 0 || cur < 0) break;
        if (is_delim((char)prev) || is_delim((char)cur)) break;
        b++;
    }
    return b;
}
```

이 규칙은 결정적(Deterministic)이므로 $k$번째 자식의 종료 오프셋 `adjust(fd, nb * (k + 1), size)`와 $(k + 1)$번째 자식의 시작 오프셋이 **항상 정확히 일치**한다. 따라서 전체 구간 `[0, size)`가 중복도 누락도 없이 분할된다.

### 1.2 `open()` 위치와 `pread()`를 통한 독립 읽기
부모에서 `open()`한 뒤 `fork()`하면 모든 자식이 **같은 시스템 파일 테이블 엔트리(공유 File Offset)**를 물려받아 `lseek()`/`read()`가 서로 충돌한다. 이를 근본적으로 차단하기 위해:
1. 각 자식이 `child_work()` 안에서 직접 `open(path, O_RDONLY)`을 호출해 독립된 디스크립터를 확보하고,
2. 오프셋을 명시적으로 지정하는 **`pread(fd, buf + got, len - got, s + got)`** 루프로 부분 읽기(Short Read)까지 안전하게 처리해 담당 구간 `[s, e)` 전체를 한 번에 메모리에 적재했다.

### 1.3 진정한 동시 실행(Concurrent) vs 순차 실행(Sequential)
`fork()` 루프 안에 `wait()`를 넣으면 첫 자식이 끝난 뒤에야 두 번째 자식이 생성되어 순차 실행이 된다. 반드시 **모든 자식을 먼저 `fork()` Fan으로 띄운 뒤**, 별도의 `while (done < n)` 루프에서 `wait(&status)`를 호출해야 커널이 여러 CPU 코어에 자식들을 동시에 스케줄링할 수 있다.

### 1.4 `HW2 → HW3` 확장: 단일 `pipe()`와 `PIPE_BUF` 원자성
`fork()`로 만든 자식은 부모와 주소 공간이 분리되어 있으므로 자식의 `primes` 변수를 부모가 직접 읽을 수 없다. `HW3`에서는 `fork()` 루프 **직전에** `pipe(fd)`를 한 번 호출해 부모와 모든 자식이 하나의 커널 파이프를 공유하도록 구성했다.

| 설계 포인트 | 이유 |
|---|---|
| **`fork()` 전에 `pipe(fd)` 생성** | `fork()`가 부모의 FD 테이블을 상속하므로 미리 열어 두어야 모든 자식이 같은 파이프를 가리킨다. |
| **자식은 `close(fd[0])`, 부모는 루프 후 `close(fd[1])`** | 쓰지 않는 파이프 끝을 정리한다. 부모가 루프 *안*에서 `fd[1]`을 닫으면 다음 자식이 쓰기 끝을 물려받지 못하므로 반드시 모든 `fork()`가 끝난 뒤 닫는다. |
| **`write(wfd, &primes, sizeof(primes))`의 원자성** | POSIX 규정상 `PIPE_BUF`(Linux 4096바이트) 이하의 단일 `write()`는 커널이 **원자적(Atomic)**으로 처리한다. `sizeof(long) == 8`바이트만 쓰므로 여러 자식이 동시에 써도 바이트가 뒤섞이지 않는다. |
| **`write()` 직전 `fflush(stdout)` 호출** | `stdout`이 파이프·파일로 리다이렉션된 완전 버퍼링 상태일 때, 자식의 `printf`가 버퍼에 남아 부모의 `read value` 출력보다 늦게 찍히는 역전 현상을 방지한다. |

---

## 2. 핵심 구현 코드 (`hw3.c` 기준)

```c
static void child_work(const char *path, int idx, int n, off_t size, int wfd) {
    int fd = open(path, O_RDONLY);
    if (fd < 0) { perror("open"); exit(1); }

    off_t nb = size / n;
    off_t s = (idx == 0) ? 0 : adjust(fd, nb * idx, size);
    off_t e = (idx == n - 1) ? size : adjust(fd, nb * (idx + 1), size);

    long count = 0, primes = 0, maxp = 0;
    if (e > s) {
        size_t len = (size_t)(e - s);
        char *buf = malloc(len + 1);
        if (!buf) { perror("malloc"); exit(1); }

        size_t got = 0;
        while (got < len) {
            ssize_t r = pread(fd, buf + got, len - got, s + (off_t)got);
            if (r < 0) { perror("pread"); exit(1); }
            if (r == 0) break;
            got += (size_t)r;
        }
        buf[got] = '\0';

        /* 공백·탭·개행(연속 구분자 포함)으로 토큰 분리 후 소수 판별 */
        size_t i = 0;
        char tok[64];
        while (i < got) {
            while (i < got && is_delim(buf[i])) i++;
            if (i >= got) break;
            size_t t = 0;
            while (i < got && !is_delim(buf[i])) {
                if (t < sizeof(tok) - 1) tok[t++] = buf[i];
                i++;
            }
            tok[t] = '\0';
            long v = atol(tok);
            count++;
            if (isPrime(v)) {
                primes++;
                if (v > maxp) maxp = v;
            }
        }
        free(buf);
    }
    close(fd);

    printf("[child %d] offset [%lld, %lld) numbers=%ld primes=%ld max=%ld\n",
           (int)getpid(), (long long)s, (long long)e, count, primes, maxp);
    fflush(stdout);

    if (write(wfd, &primes, sizeof(primes)) != sizeof(primes)) {
        perror("write");
        exit(1);
    }
    close(wfd);
    exit(0);
}
```

```c
/* main()의 파이프 생성, Fan fork, wait + read 집계 */
int fd[2];
if (pipe(fd) < 0) { perror("pipe"); return 1; }

for (int i = 0; i < n; i++) {
    pid_t pid = fork();
    if (pid < 0) { perror("fork"); return 1; }
    if (pid == 0) {
        close(fd[0]);                     /* 자식은 읽기 끝 미사용 */
        child_work(path, i, n, size, fd[1]);
    }
}
close(fd[1]);                             /* 모든 자식 생성 후 부모 쓰기 끝 닫기 */

long total = 0;
for (int done = 1; done <= n; done++) {
    int status;
    pid_t w = wait(&status);
    if (w < 0) { perror("wait"); break; }
    printf("[parent %d] child %d terminated (%d/%d)\n",
           (int)getpid(), (int)w, done, n);
    fflush(stdout);

    long value = 0;
    if (read(fd[0], &value, sizeof(value)) != sizeof(value)) {
        perror("read");
        break;
    }
    printf("[parent %d] read value is %ld.\n", (int)getpid(), value);
    fflush(stdout);
    total += value;
}
close(fd[0]);
printf("[parent %d] Found %ld prime numbers in total.\n", (int)getpid(), total);
```

---

## 3. 실행 결과 및 검증 (`numbers.txt`, 1~4 프로세스)

`numbers.txt`(크기 `3,459,206` 바이트)를 대상으로 프로세스 수 $N = 1, 2, 3, 4$를 변화시키며 실행한 실제 출력과 검증 결과는 다음과 같다.

### 3.1 `HW3` 실제 실행 로그 ($N = 1$ vs $N = 4$)

```text
=== N = 1 ===
[child 20] offset [0, 3459206) numbers=500000 primes=39159 max=999979
[parent 19] child 20 terminated (1/1)
[parent 19] read value is 39159.
[parent 19] Found 39159 prime numbers in total.

=== N = 4 ===
[child 32] offset [0, 864804) numbers=125000 primes=9780 max=999961
[parent 31] child 32 terminated (1/4)
[parent 31] read value is 9780.
[child 35] offset [2594403, 3459206) numbers=125020 primes=9723 max=999769
[parent 31] child 35 terminated (2/4)
[parent 31] read value is 9723.
[child 34] offset [1729602, 2594403) numbers=124976 primes=9739 max=999671
[parent 31] child 34 terminated (3/4)
[parent 31] read value is 9739.
[child 33] offset [864804, 1729602) numbers=125004 primes=9917 max=999979
[parent 31] child 33 terminated (4/4)
[parent 31] read value is 9917.
[parent 31] Found 39159 prime numbers in total.
```

### 3.2 프로세스 수($N = 1 \sim 4$)별 경계 분할 및 불변량 검증

| $N$ | 조정된 바이트 구간 분할 | 읽은 수 합계 | 소수 개수 합계 | 전체 최댓값 |
|---|---|---|---|---|
| **1** | `[0, 3459206)` | `500,000` | **`39,159`** | `999,979` |
| **2** | `[0, 1729608)` · `[1729608, 3459206)` | `250,005 + 249,995 = 500,000` | `19,697 + 19,462 =` **`39,159`** | `999,979` |
| **3** | `[0, 1153072)` · `[1153072, 2306136)` · `[2306136, 3459206)` | `166,677 + 166,634 + 166,689 = 500,000` | `13,042 + 13,110 + 13,007 =` **`39,159`** | `999,979` |
| **4** | `[0, 864804)` · `[864804, 1729602)` · `[1729602, 2594403)` · `[2594403, 3459206)` | `125,000 + 125,004 + 124,976 + 125,020 = 500,000` | `9,780 + 9,917 + 9,739 + 9,723 =` **`39,159`** | `999,979` |

---

## 4. 결과 해석 및 주의점

1. **경계 보정 정확성 검증**: 예를 들어 $N = 2$일 때 단순 2등분 지점은 `3459206 / 2 = 1729603`이지만 `adjust()`가 숫자 중간을 피해 `1729608`로 5바이트 밀어냈다. 모든 $N \in \{1, 2, 3, 4\}$에서 읽은 수 총합(`500,000`)과 소수 총합(`39,159`), 최댓값(`999,979`)이 완전히 일치해 토큰 누락·중복이 없음을 확인했다.
2. **동시 실행(Concurrency) 입증**: $N = 4$ 실행 로그에서 자식 생성 순서는 `PID 32 → 33 → 34 → 35`였지만, 실제 종료 순서는 **`32 → 35 → 34 → 33`**으로 비결정적으로 뒤바뀌었다. 여러 자식이 실제로 동시에 스케줄링되어 실행되었다는 직접적인 증거다.
3. **`wait()` 반환 자식과 `read()` 값의 대응 관계**: 파이프는 FIFO(선입선출) 큐다. 자식 A가 `write()`를 먼저 끝내고 자식 B가 미세하게 늦게 `write()`했더라도 커널 스케줄링에 따라 B의 종료가 `wait()`에 먼저 잡힐 수 있다. 이번 과제처럼 **총합(`total += value`)**만 필요할 때는 순서와 무관하게 정확하지만, 만약 **어느 자식이 보낸 값인지까지 식별**해야 한다면 `struct { pid_t pid; long primes; }` 형태로 PID를 함께 패킹해 보내거나 자식별 개별 파이프를 두어야 한다.

---

### 관련 문서
- 프로세스 생성·동기화 이론: [UNIX 프로세스 제어: fork, wait, exec](../03-processes-and-control/unix-process-control.md)
- 저수준 I/O·`pread`·`fflush` 이론: [UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)
- `stat()` 메타데이터 이론: [파일 시스템, 디렉터리, Inode와 링크(Hard vs Symbolic)](../05-files-and-directories/files-directories-and-links.md)
- `pipe()` IPC 이론: [UNIX 특수 파일: Pipe와 FIFO(Named Pipe)](../06-special-files-and-ipc/pipes-fifos-and-filters.md)
- 이전 실습: [리눅스 C 개발 환경 구축과 분할 컴파일 실습 (HW1, EX)](./linux-c-setup-and-compilation.md)

[← 이전: HW1 & 분할 컴파일 실습](./linux-c-setup-and-compilation.md) · [US6B 목차](../README.md)
