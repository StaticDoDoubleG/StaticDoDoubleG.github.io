---
title: 시간 표현, 고해상도 클럭과 POSIX 타이머
description: POSIX Epoch·time/difftime·struct tm 9필드와 POSIX:TSF, gettimeofday(obsolete·tzp NULL·35분 오버플로) vs clock_gettime/clock_getres/clock_settime, sleep/nanosleep, POSIX:XSI setitimer, POSIX:TMR timer_create(struct itimerspec·SIGEV_NONE)·오버런, 상대 타이머 드리프트 보정 수식과 TIMER_ABSTIME
course: US6B
theme: 07-signals-and-timers
order: 11
tags: [UNIX, Time, Clock, Timer, clock_gettime, clock_settime, setitimer, timer_create, Timer-Drift, TIMER_ABSTIME]
---

# 시간 표현, 고해상도 클럭과 POSIX 타이머

시스템에서 시간을 다루다 보면 생각보다 API가 여러 갈래로 나뉘어 있어서 뭘 써야 할지 헷갈릴 때가 많다. `time()`, `gettimeofday()`, `clock_gettime()`, `setitimer()`, `timer_create()`가 각자 언제 쓰이는지, 그리고 주기 타이머를 대충 상대 시간으로 걸어 두었을 때 왜 오차(Drift)가 슬금슬금 쌓이는지 정리해 보았다.

---

## 1. POSIX 시간 표현과 `struct tm`의 오프셋 함정

POSIX 시스템은 **Epoch (`1970년 1월 1일 00:00:00 UTC`)** 이후 흐른 초를 `time_t`로 센다. (32비트 부호 있는 `long` 환경이라면 약 68년 뒤인 **2038년 오버플로**가 기다리고 있다.)

```c
#include <time.h>

time_t time(time_t *tloc);                  /* tloc != NULL이면 *tloc에도 저장; 실패 시 (time_t)-1 */
double difftime(time_t time1, time_t time0);/* 이식성 있게 time1 - time0 (초) 반환; 오류 정의 없음 */

struct tm *gmtime(const time_t *timer);     /* time_t -> UTC struct tm */
struct tm *localtime(const time_t *timer);  /* time_t -> 로컬 시간대 struct tm */
char *asctime(const struct tm *timeptr);    /* struct tm -> 26바이트 문자열 ('\n' 포함) */
char *ctime(const time_t *clock);           /* asctime(localtime(clock))과 동일 */
```

여기서 자주 헷갈리는 지점이 두 가지 있다.
1. **정적 버퍼 공유**: `gmtime`, `localtime`, `asctime`, `ctime`은 전부 내부 정적 버퍼를 돌려주므로 연속 호출하면 앞의 결과가 덮이고 멀티스레드에서도 깨진다. 스레드 안전한 코드에서는 **POSIX:TSF (Thread-Safe Functions)** 확장의 `_r` 버전(`localtime_r`, `ctime_r` 등)을 써야 한다.
2. **`struct tm`의 어긋난 기준값**: 날짜를 찍어 보고 1900년 덜 나오거나 한 달 밀려서 당황한 적이 한 번쯤 있을 것이다.

| 필드 | 범위 및 의미 | 주의사항 |
|---|---|---|
| `tm_sec` / `tm_min` / `tm_hour` | `[0, 59]` / `[0, 59]` / `[0, 23]` | 24시간 형식 |
| `tm_mday` / `tm_mon` / `tm_year` | `[1, 31]` / **`[0, 11]`** / **1900년 이후 경과 연수** | 출력 시 **`tm_mon + 1`**, **`tm_year + 1900`** 필요 |
| `tm_wday` / `tm_yday` / `tm_isdst` | `[0, 6]`(일=0) / `[0, 365]`(1월 1일=0) / 서머타임 플래그 | `tm_wday`·`tm_yday` 모두 0-indexed |

---

## 2. 실행 시간 재기: `gettimeofday()` 대신 `clock_gettime()`

초 단위(`time_t`)로는 함수 실행 시간을 잴 수 없다. 오래된 코드에는 `gettimeofday()`가 많이 보이지만, POSIX.1-2008부터는 obsolete 처리되었고 이제는 **`clock_gettime()`**이 표준이다.

| 구분 | `gettimeofday()` (POSIX:XSI) | `clock_gettime()` (POSIX:TMR) |
|---|---|---|
| **헤더 / 구조체** | `<sys/time.h>` · `struct timeval` (`tv_sec`, `tv_usec`) | `<time.h>` · `struct timespec` (`tv_sec`, `tv_nsec`) |
| **해상도** | 마이크로초 ($\mu\text{s}, 10^{-6}\text{ s}$) | **나노초 ($\text{ns}, 10^{-9}\text{ s}$)** |
| **클럭 선택** | 불가 (시스템 시각 고정) | `CLOCK_REALTIME`(필수, 벽시계), `CLOCK_MONOTONIC`(부팅 후 단조 증가) |
| **표준 상태** | **POSIX.1-2008부터 Obsolete** | **현행 표준 권장 API** (구형 glibc에서는 `-lrt` 링크) |

### 2.1 `gettimeofday()` 규약과 32비트 35분 오버플로
```c
#include <sys/time.h>
int gettimeofday(struct timeval *restrict tp, void *restrict tzp);  /* tzp는 반드시 NULL, 성공 0 */
```
마이크로초 차이 `MILLION * (tpend.tv_sec - tpstart.tv_sec) + (tpend.tv_usec - tpstart.tv_usec)`를 32비트 `long` 변수에 담으면 최댓값이 $2^{31} - 1\ \mu\text{s} \approx 2,147\text{초} \approx \mathbf{35\text{분}}$이다. 그 이상 걸리는 작업을 잴 때는 64비트 정수나 `double`을 써야 오버플로를 피한다.

### 2.2 POSIX 실시간 클럭 API (`clock_getres`, `clock_gettime`, `clock_settime`)
```c
#include <time.h>

int clock_getres(clockid_t clock_id, struct timespec *res);          /* 클럭 해상도(최소 틱) 조회 */
int clock_gettime(clockid_t clock_id, struct timespec *tp);          /* 현재 클럭 시각 조회 (0 / -1) */
int clock_settime(clockid_t clock_id, const struct timespec *tp);    /* 클럭 시각 설정 (권한 필요) */
```

```c
/* clockrealtimetiming.c: 표준 실행 시간 측정 패턴 */
#define MILLION 1000000L

struct timespec tpstart, tpend;
clock_gettime(CLOCK_REALTIME, &tpstart);
function_to_time();
clock_gettime(CLOCK_REALTIME, &tpend);

long timedif = MILLION * (tpend.tv_sec - tpstart.tv_sec)
             + (tpend.tv_nsec - tpstart.tv_nsec) / 1000;
printf("Elapsed time: %ld microseconds\n", timedif);
```

---

## 3. 잠깐 재우기: `sleep()` vs `nanosleep()`

| 함수 | 해상도 | 시그널 중단 시 동작 |
|---|---|---|
| `unsigned sleep(unsigned seconds)` (`<unistd.h>`) | 초 | 남은 미휴면 초 반환 (구형 구현에서는 `SIGALRM`과 충돌 가능) |
| `int nanosleep(const struct timespec *rqtp, struct timespec *rmtp)` (`<time.h>`) | 나노초 | 시그널 중단 시 `-1`(`errno == EINTR`), `rmtp != NULL`이면 **잔여 시간 기록** (`SIGALRM` 무간섭) |

---

## 4. 클럭 vs 타이머, 그리고 두 종류의 인터벌 타이머

**클럭(Clock)**이 계속 **올라가는(Count-up)** 계수기라면, **타이머(Timer)**는 설정한 시간에서 `0`으로 **내려오다가(Count-down)** 바닥을 치는 순간 프로세스에 시그널을 쏘는 장치다.

### 4.1 POSIX:XSI 인터벌 타이머 (`setitimer` / `getitimer`)

프로세스마다 용도가 고정된 3개 타이머를 쓸 수 있다(`<sys/time.h>`). `ovalue != NULL`이면 직전 설정이 저장된다.

```c
struct itimerval {
    struct timeval it_interval;  /* 재장전 주기 (0이면 단발성 one-shot) */
    struct timeval it_value;     /* 다음 만료까지 남은 시간 (0이면 타이머 정지) */
};
int getitimer(int which, struct itimerval *value);
int setitimer(int which, const struct itimerval *restrict value,
              struct itimerval *restrict ovalue);
```

| 타이머 (`which`) | 감소하는 시간 기준 | 발생 시그널 |
|---|---|---|
| `ITIMER_REAL` | 실제 경과 시간 (Wall-clock) | `SIGALRM` |
| `ITIMER_VIRTUAL` | 프로세스의 **사용자 모드 CPU 실행 시간**만 | `SIGVTALRM` |
| `ITIMER_PROF` | 사용자 모드 CPU 시간 + **프로세스 대신 실행된 커널(시스템 콜·I/O) 시간** | `SIGPROF` |

```c
/* periodicasterisk.c: 2초 주기 ITIMER_PROF + SIGPROF 핸들러 */
static void myhandler(int s) {
    (void)s;
    write(STDERR_FILENO, "*", 1);   /* Async-signal-safe 출력 */
}
static int setupitimer(void) {
    struct itimerval value;
    value.it_interval.tv_sec = 2; value.it_interval.tv_usec = 0;
    value.it_value = value.it_interval;
    return setitimer(ITIMER_PROF, &value, NULL);
}

/* xsitimer.c: ITIMER_VIRTUAL 카운트다운으로 사용자 CPU 시간 측정 */
struct itimerval ovalue = {{0, 0}, {MILLION, 0}}, value;
setitimer(ITIMER_VIRTUAL, &ovalue, NULL);
function_to_time();
getitimer(ITIMER_VIRTUAL, &value);
long dif = MILLION * (ovalue.it_value.tv_sec - value.it_value.tv_sec)
         + (ovalue.it_value.tv_usec - value.it_value.tv_usec);
```

### 4.2 POSIX:TMR 인터벌 타이머 (`timer_create` / `timer_settime`)

XSI 타이머는 프로세스당 3개가 끝이지만, **POSIX:TMR 타이머**는 원하는 만큼 **여러 개의 독립 나노초 타이머**를 만들 수 있다(`fork()`로 상속되지는 않는다).

```c
#include <signal.h>
#include <time.h>

struct itimerspec {
    struct timespec it_interval;  /* 타이머 주기 */
    struct timespec it_value;     /* 최초 만료 시간 (0이면 정지) */
};

int timer_create(clockid_t clock_id, struct sigevent *restrict evp, timer_t *restrict timerid);
int timer_settime(timer_t timerid, int flags, const struct itimerspec *value,
                  struct itimerspec *ovalue);
int timer_gettime(timer_t timerid, struct itimerspec *value);
int timer_getoverrun(timer_t timerid);
int timer_delete(timer_t timerid);
```

- **통지 설정 (`evp`)**: `NULL`이면 기본 시그널(`CLOCK_REALTIME` → `SIGALRM`), `sigev_notify = SIGEV_SIGNAL`이면 지정 시그널(`sigev_signo`) 생성, **`SIGEV_NONE`**이면 만료 시 시그널을 보내지 않는다.
- **타이머 오버런 (`timer_getoverrun`)**: 이전 만료 시그널을 아직 처리 못 해 Pending 상태인데 같은 타이머가 또 만료되면, 표준 시그널은 중복 큐잉되지 않아 만료가 묻힌다. `timer_getoverrun()`으로 그렇게 놓친 횟수를 확인할 수 있다.
- **`tmrtimer.c` 측정 패턴**: `timer_create(CLOCK_REALTIME, NULL, &timerid)` → `timer_settime(timerid, 0, &ovalue, NULL)`(`it_value.tv_sec = MILLION`) → `function_to_time()` → `timer_gettime(timerid, &nvalue)`로 `ovalue - nvalue`를 뺄 수도 있다.
- **측정 방식 비교**: 같은 1억 회 루프를 4가지 방식으로 측정해 보면(`gettimeofday` ~137 ms, `clock_gettime` ~137 ms, `ITIMER_VIRTUAL` ~140 ms, `timer_create` ~136 ms) 수치는 비슷하게 나오지만, 타이머 카운트다운으로 시간을 재는 것은 본래 목적이 아니다. 실행 시간 측정에는 **`clock_gettime()`**을 쓰는 것이 표준이다.

---

## 5. 주기 타이머의 드리프트(Timer Drift)를 잡는 두 가지 방법

![시그널 생명주기와 주기 타이머 드리프트 제어](../assets/signal-lifecycle-and-timers.svg)

주기 타이머를 매번 "지금 시각 + 주기"로 다시 걸면 오차(**Drift**)가 계속 누적된다. ① 핸들러가 재장전하는 데 걸리는 **재설정 지연(Reset Latency)**($+5\ \mu\text{s}$씩 누적)과 ② **클럭 해상도 양자화** 때문이다. 예를 들어 `10 ms` 해상도 클럭에서 `22 ms` 주기를 원하면, 1회차 `30 ms`($+8$), 2회차 `30 + 22 = 52 → 60 ms`($+16$), 3회차 `60 + 22 = 82 → 90 ms`($+24$) 식으로 매 주기 `+8 ms`씩 밀린다.

### 방법 1: 상대 타이머의 소프트웨어 보정 수식
현재 만료된 시각 대신 **이상적인 목표 시각 $T$**를 들고 다니며 다음 간격을 역산한다.
1. 최초 목표 시각 저장: $T = \text{current\_time} + 22\text{ ms}$, 타이머를 $22\text{ ms}$로 설정 (`30 ms`에 만료)
2. 핸들러 실행 시 다음 상대 간격을 **$(T - \text{current\_time}) + 22\text{ ms}$**로 설정 (예: $(22 - 30) + 22 = 14\text{ ms}$ → $30 + 14 = 44 \to \mathbf{50\text{ ms}}$에 만료, 오차가 $+6\text{ ms}$로 줄어든다)
3. $T \leftarrow T + 22\text{ ms}$로 갱신

### 방법 2: `POSIX:TMR` 절대 시각 타이머 (`TIMER_ABSTIME`)
`timer_settime()`의 `flags`에 **`TIMER_ABSTIME`**을 넘기면 `it_value`가 상대 간격이 아니라 **절대 목표 시각 $T$**로 해석된다. 핸들러에서는 그냥 $T \leftarrow T + 22\text{ ms}$만 더해 다시 걸면 된다. 하드웨어 해상도 때문에 순간 오차를 `0`으로 만들 수는 없지만, **오차가 1 클럭 틱($< 10\text{ ms}$) 안에 묶여서 장기 누적 드리프트가 생기지 않는다**.

---

### 관련 문서
- 이전: [UNIX 시그널 심화: 마스크, sigaction, 대기 메커니즘과 AIO](./signals-masks-and-async-handling.md)
- 다음: [POSIX Threads(Pthreads) 기초와 생명주기](../08-threads-and-synchronization/posix-threads-and-lifecycle.md)
- `abstime`을 사용하는 조건 변수 대기(`pthread_cond_timedwait`): [뮤텍스, 조건 변수와 스레드 동기화](../08-threads-and-synchronization/mutexes-and-condition-variables.md)

[← 이전: UNIX 시그널 심화](./signals-masks-and-async-handling.md) · [US6B 목차](../README.md) · [다음: POSIX Threads →](../08-threads-and-synchronization/posix-threads-and-lifecycle.md)
