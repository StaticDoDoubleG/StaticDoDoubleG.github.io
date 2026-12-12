---
title: 파일 시스템, 디렉터리, Inode와 링크(Hard vs Symbolic)
description: 디렉터리 엔트리와 경로명, chdir·getcwd·PATH 보안, opendir/readdir/closedir 순회, stat/lstat과 struct stat·S_ISDIR, 다단계 Inode 블록 포인터 용량 계산, 하드 링크와 심볼릭 링크의 구조적 차이 및 삭제·재생성 동작
course: US6B
theme: 05-files-and-directories
order: 8
tags: [UNIX, Filesystem, Directory, Inode, stat, lstat, readdir, Hard-Link, Symbolic-Link]
---

# 파일 시스템, 디렉터리, Inode와 링크(Hard vs Symbolic)

[UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)에서 이미 열린 파일의 바이트를 읽고 쓰는 법을 살펴보았다면, 이번에는 한 층 더 내려가 **파일 시스템 자체가 디스크 위에서 파일 이름, 메타데이터, 데이터 블록을 어떻게 엮어 두고 있는지** 정리해 보았다. 디렉터리 엔트리와 Inode가 따로 논다는 사실만 제대로 이해해도, 수십 GB짜리 영상 파일에 `mv`를 쳤을 때 왜 0.1초 만에 이동이 끝나는지, 그리고 하드 링크와 심볼릭 링크가 원본을 지웠을 때 왜 완전히 다르게 반응하는지 한 번에 납득이 간다.

![UNIX Inode 다단계 블록 포인터와 하드 링크 vs 심볼릭 링크](../assets/inode-and-links.svg)

---

## 1. 파일 시스템, 디렉터리와 경로명

파일 시스템 덕분에 애플리케이션은 물리 디스크의 몇 번 섹터 같은 복잡한 주소 대신 그냥 **파일명과 오프셋**만 말하면 된다.

- **디렉터리(Directory)**: 폴더라고 부르지만 사실 정체는 `(inode 번호, 파일명)` 쌍을 쭉 적어 둔 **디렉터리 엔트리(Directory Entry)** 목록 파일이다. 터미널에서 `ls -i`를 쳐 보면 파일 이름 앞에 Inode 번호가 나란히 붙어 나온다.
- **디렉터리 5가지 구분**: **루트 디렉터리(`/`)**, **부모 디렉터리(`..`)**, **현재 작업 디렉터리(`.`)**, **홈 디렉터리(`~`, 로그인하자마자 떨어지는 위치)**, **하위 디렉터리(Sub-directory)**.
- **절대 경로(Fully Qualified Pathname) vs 상대 경로**: `/`로 시작하면 루트 기준 절대 경로, 아니면 지금 서 있는 위치(CWD) 기준 상대 경로다. 예를 들어 `/dirA/dirB`에 있을 때 `/dirA/my1.dat`은 `../my1.dat`, `./../my1.dat`, `../../dirA/my1.dat`처럼 무한히 많은 상대 경로로 지칭할 수 있지만 실무에서는 가장 짧은 경로를 쓴다.

### 1.1 작업 디렉터리 제어 (`chdir`, `getcwd`)와 `PATH` 보안

```c
#include <limits.h>
#include <stdio.h>
#include <unistd.h>

#ifndef PATH_MAX
#define PATH_MAX 255    /* 일부 POSIX 환경 미정의 대비 폴백 (Linux는 보통 4096) */
#endif

int main(void) {
    char cwd[PATH_MAX];

    if (chdir("/tmp") == -1) {
        perror("chdir");
        return 1;
    }
    if (getcwd(cwd, sizeof cwd) == NULL) {
        perror("getcwd");
        return 1;
    }
    printf("Current directory: %s (PATH_MAX=%d)\n", cwd, PATH_MAX);
    return 0;
}
```

- **`chdir(path)`**: 성공 시 `0`, 실패 시 `-1`. 주의할 점은 **현재 프로세스의 작업 디렉터리만** 바꿀 뿐, 프로그램을 실행한 부모 셸의 위치까지 바뀌지는 않는다는 것이다.
- **`getcwd(buf, size)`**: `'\0'` 포함 최대 `size`바이트까지 현재 절대 경로를 채워 주고 `buf` 포인터(실패 시 `NULL`)를 반환한다.
- **`PATH` 환경 변수와 보안**: 셸에 `ls`처럼 경로 없는 명령어를 입력하면 `~/.profile`이나 `~/.bashrc`에 설정된 `PATH`를 **왼쪽에서 오른쪽으로** 탐색해 처음 일치하는 실행 파일을 띄운다(`which ls`로 어느 경로의 파일이 선택되는지 확인할 수 있다). `./` 입력을 줄이려고 **`.`을 `PATH` 맨 앞에 넣어 두는 것은 위험하다**. 공유 디렉터리에 악성 `ls` 바이너리가 놓여 있으면 `/usr/bin/ls`보다 먼저 실행될 수 있기 때문이다. `.`은 넣지 않거나, 필요하더라도 맨 뒤에 두는 편이 안전하다.

---

## 2. 디렉터리 순회 API (`opendir`, `readdir`, `closedir`)

일반 파일을 `open`/`read`/`close`로 다루듯, 디렉터리 안의 항목 목록을 읽어 올 때는 전용 디렉터리 스트림(`DIR *`)을 연다.

```c
#include <dirent.h>
#include <errno.h>
#include <stdio.h>

int main(int argc, char *argv[]) {
    if (argc != 2) {
        fprintf(stderr, "Usage: %s directory_name\n", argv[0]);
        return 1;
    }

    DIR *dirp = opendir(argv[1]);
    if (dirp == NULL) {
        perror("opendir");
        return 1;
    }

    struct dirent *direntp;
    while ((direntp = readdir(dirp)) != NULL) {
        printf("%lu\t%s\n", (unsigned long)direntp->d_ino, direntp->d_name);
    }

    while ((closedir(dirp) == -1) && (errno == EINTR)) {
        /* 시그널 중단 시 재시도 */
    }
    return 0;
}
```

| 함수 | 역할 및 반환값 |
|---|---|
| `DIR *opendir(const char *dirname)` | 디렉터리 스트림 열기 (성공 `DIR *`, 실패 `NULL`) |
| `struct dirent *readdir(DIR *dirp)` | 다음 엔트리 반환 및 커서 전진 (끝 또는 오류 시 `NULL`, 알파벳순 정렬은 보장 안 됨) |
| `void rewinddir(DIR *dirp)` | 디렉터리 스트림 커서를 첫 항목으로 되감기 |
| `int closedir(DIR *dirp)` | 디렉터리 스트림 닫기 (성공 `0`, 실패 `-1`) |

`struct dirent`에는 OS마다 부가 필드가 붙기도 하지만, 이식성 있게 믿고 쓸 수 있는 필드는 `d_ino`(Inode 번호)와 `d_name`(파일명) 두 가지다.

---

## 3. 파일 메타데이터 조회 (`stat`, `lstat`)와 파일 유형 판별

파일의 크기, 권한, 링크 수, 수정 시각 같은 Inode 정보는 `stat()` 계열로 읽어 `struct stat`에 받아 온다.

```c
#include <sys/stat.h>

int stat(const char *restrict path, struct stat *restrict buf);
int lstat(const char *restrict path, struct stat *restrict buf);
int fstat(int fd, struct stat *buf);   /* 이미 열린 파일 디스크립터 대상 */
```

- **`stat` vs `lstat`**: 일반 파일에서는 차이가 없지만, `path`가 **심볼릭 링크**일 때 갈린다. `stat()`은 링크를 따라가 **원본 대상의 정보**를 가져오고, `lstat()`은 링크를 따라가지 않고 **심볼릭 링크 그 자체의 정보**를 가져온다.

| 필드 | 타입 | 의미 |
|---|---|---|
| `st_dev` / `st_ino` | `dev_t` / `ino_t` | 파일이 속한 장치 ID / 파일 시스템 내 고유 Inode 번호 |
| `st_mode` | `mode_t` | **파일 유형 + 접근 권한(rwx)** 비트마스크 |
| `st_nlink` | `nlink_t` | 해당 Inode를 가리키는 하드 링크 개수 |
| `st_uid` / `st_gid` | `uid_t` / `gid_t` | 소유자 UID / 그룹 GID |
| `st_size` | `off_t` | 일반 파일: 파일 크기(바이트) / **심볼릭 링크: 저장된 대상 경로 문자열의 길이** |
| `st_atime` / `st_mtime` / `st_ctime` | `time_t` | 마지막 접근 시각 / 데이터 수정 시각 / Inode 메타데이터 변경 시각 |

### `st_mode` 파일 유형 판별 매크로와 표준 디렉터리 계층

`st_mode`의 비트를 손으로 마스킹하는 대신 `<sys/stat.h>`가 제공하는 매크로를 쓰면 된다.

| 매크로 | 참(non-zero)이 되는 파일 유형 |
|---|---|
| `S_ISREG(m)` / `S_ISDIR(m)` | 일반 파일(Regular file) / 디렉터리(Directory) |
| `S_ISLNK(m)` / `S_ISFIFO(m)` | 심볼릭 링크(Symbolic link) / 파이프·FIFO 특수 파일 |
| `S_ISCHR(m)` / `S_ISBLK(m)` / `S_ISSOCK(m)` | 문자 장치 / 블록 장치 / 소켓 특수 파일 |

```c
#include <stdio.h>
#include <sys/stat.h>
#include <time.h>

int is_directory(const char *path) {
    struct stat statbuf;
    if (stat(path, &statbuf) == -1) {
        return 0;
    }
    return S_ISDIR(statbuf.st_mode);
}

void print_last_access(const char *path) {
    struct stat statbuf;
    if (stat(path, &statbuf) == -1) {
        perror("stat");
        return;
    }
    /* 주의: ctime()은 내부 static 버퍼를 쓰므로 연속 호출 시 앞의 값이 덮어써진다 */
    printf("%s last accessed at %s", path, ctime(&statbuf.st_atime));
}
```

참고로 대표적인 UNIX 표준 디렉터리 계층은 `/dev`(장치 특수 파일), `/etc`(시스템 설정), `/home`(사용자 홈), `/opt`(응용 패키지), `/usr`(공유 프로그램·라이브러리), `/var`(로그 등 가변 파일)로 구성된다.

---

## 4. Inode 다단계 블록 포인터: 작은 구조체로 64 TB까지 담는 법

POSIX 표준이 디스크 레이아웃까지 강제하지는 않지만, 전통적인 UNIX 파일 시스템은 **변형 트리 구조(Modified Tree Structure)**와 **고정 크기 Inode + 다단계 블록 포인터**를 쓴다(참고로 UNIX 커널은 확장자 `.txt`, `.c`로 파일 유형을 강제하지 않는다).

- 파일 시스템을 포맷할 때 총 Inode 개수가 정해지므로, 디스크 용량이 남아 있어도 자잘한 파일을 너무 많이 만들어 Inode가 바닥나면 새 파일을 못 만드는 경우가 생긴다.
- Inode 자체에는 파일 내용이 아니라 **메타데이터 + 데이터 블록 포인터**만 들어가므로 파일이 1바이트든 10 GB든 Inode 크기는 똑같다.

### 디렉터리 엔트리와 Inode를 떼어 놓아서 얻는 이득 4가지
1. **빠른 이름 변경**: `rename`은 디렉터리 엔트리의 문자열만 바꾸고 끝난다.
2. **같은 파티션 내 즉각적인 `mv`**: 수 GB 영상 파일도 데이터 블록을 건드리지 않고 디렉터리 엔트리만 옮기므로 즉시 이동한다. (반면 `cp`는 새 Inode를 만들고 블록을 일일이 복사하므로 시간이 걸린다.)
3. **한 파일에 여러 이름**: 여러 디렉터리에서 같은 Inode를 가리키는 하드 링크를 둘 수 있다.
4. **가벼운 디렉터리**: 디렉터리는 `(inode, name)`만 들고 있으니 탐색이 빠르다.

### 4.1 Inode 블록 포인터 최대 파일 크기 계산 예시

128바이트짜리 작은 Inode 하나로 얼마나 큰 파일까지 감당할 수 있는지, 8 KB 블록 기준으로 직접 계산해 보았다.
- **조건**: Inode 크기 = `128 B`, 메타데이터 = `68 B`, 블록 포인터 크기 = `4 B` (32비트), 데이터 블록 크기 = `8 KB` ($8 \times 2^{10} = 8,192\text{ B}$), 간접 포인터 3개(Single / Double / Triple 각 1개).
- **직접 포인터 개수**: $\frac{128 - 68 - (3 \times 4)}{4} = \frac{48}{4} = 12\text{개}$
- **간접 블록 1개당 포인터 개수**: $\frac{8,192\text{ B}}{4\text{ B}} = 2,048\text{개}$ ($2 \times 2^{10}$)

| 포인터 계층 | 계산식 | 최대 표현 용량 |
|---|---|---|
| **Direct (12개)** | $12 \times 8\text{ KB}$ | **$96\text{ KB}$** ($98,304\text{ B}$) |
| **Single Indirect (1개)** | $2,048 \times 8\text{ KB} = (2 \times 2^{10})(8 \times 2^{10})$ | **$16\text{ MB}$** ($16,777,216\text{ B}$) |
| **Double Indirect (1개)** | $2,048^2 \times 8\text{ KB}$ | **$32\text{ GB}$** |
| **Triple Indirect (1개)** | $2,048^3 \times 8\text{ KB}$ | **$64\text{ TB}$** |

작은 파일은 Direct 포인터만으로 디스크를 한 번만 읽어 처리하고, 큰 파일은 간접 단계를 타고 내려가며 64 TB까지 표현하는 구조다.

---

## 5. 하드 링크(Hard Link) vs 심볼릭 링크(Symbolic Link)

**링크(Link)**는 파일 이름과 Inode 사이의 연결이다. 사실 우리가 평소에 보는 **디렉터리 엔트리 그 자체가 파일명과 Inode를 직접 묶는 하드 링크(Hard Link)**다. 반면 **심볼릭 링크(Symbolic/Soft Link)**는 자기만의 별도 Inode를 갖고 데이터 블록 안에 대상 경로 문자열을 적어 두는 간접 연결이다. OS가 경로를 해석하다 심볼릭 링크를 만나면 거기 적힌 경로를 따라가고, 심볼릭 링크가 또 다른 심볼릭 링크를 가리키는 연쇄 구조라도 결국 하드 링크와 실제 파일이 나올 때까지 계속 추적한다.

```c
#include <stdio.h>
#include <unistd.h>

/* 셸: ln /dirA/name1 /dirB/name2 */
if (link("/dirA/name1", "/dirB/name2") == -1)
    perror("Failed to make a new link in /dirB");

/* 셸: ln -s /dirA/name1 /dirB/name2 */
if (symlink("/dirA/name1", "/dirB/name2") == -1)
    perror("Failed to create a symbolic link in /dirB");

/* 셸: rm /dirB/name2 */
if (unlink("/dirB/name2") == -1)
    perror("Failed to unlink /dirB/name2");
```

| 비교 항목 | 하드 링크 (Hard Link) | 심볼릭 링크 (Soft / Symbolic Link) |
|---|---|---|
| **Inode 관계** | 원본과 **동일한 Inode 번호** 공유 | **별도의 새 Inode** 할당 (데이터 블록에 대상 경로 문자열 저장) |
| **`st_nlink` 변화** | 대상 Inode의 `st_nlink` **증가** (`1 → 2`) | 대상 Inode의 `st_nlink`에 **영향 없음** |
| **파일 시스템 경계** | 같은 파일 시스템 내부에서만 가능 | 서로 다른 파일 시스템·파티션 간에도 가능 |
| **디렉터리 링크** | 원칙적으로 불가 (트리 순환 방지) | 가능 |
| **실제 데이터 해제 조건** | `st_nlink == 0` **AND** 열린 파일 디스크립터가 `0`일 때 | 심볼릭 링크 삭제 시 링크 Inode만 해제 (원본 유지) |

### 5.1 원본을 지우고 다시 만들어 보면 차이가 드러난다 (`temp.c`, `temp2.c`, `tempsym.c`)

말로만 비교하면 헷갈리는데, 원본 `temp.c`에 하드 링크(`ln temp.c temp2.c`)와 심볼릭 링크(`ln -s temp.c tempsym.c`)를 걸어 두고 원본을 지웠다가 다시 만들어 보면 차이가 눈에 들어온다.

1. **생성 직후 (`ls -li`)**: `temp.c`와 `temp2.c`는 같은 Inode 번호를 공유하고(`st_nlink = 2`), `tempsym.c`는 딴 Inode를 달고 `"temp.c"`라는 이름표만 들고 있다.
2. **수정**: `temp2.c`로 고치든 `tempsym.c`로 고치든 같은 파일 내용이 바뀐다.
3. **원본 삭제 (`rm temp.c`)**:
   - `temp2.c`(하드 링크): `unlink("temp.c")`는 엔트리 하나를 지우고 `st_nlink`를 `2 → 1`로 줄였을 뿐이므로 **데이터가 그대로 살아 있다**.
   - `tempsym.c`(심볼릭 링크): 바라보던 `"temp.c"`가 사라졌으니 **Dangling Pointer(끊어진 링크)**가 되어 열기에 실패한다.
4. **새 `temp.c` 재생성**:
   - 새로 만든 `temp.c`는 **새로운 Inode**를 받는다.
   - `temp2.c`는 여전히 **예전 Inode와 예전 내용**을 붙들고 있다.
   - 반면 `tempsym.c`는 경로 이름 `"temp.c"`를 따라가므로 **새로 만든 `temp.c`에 다시 연결**된다.

---

### 관련 문서
- 이전: [UNIX 저수준 I/O와 커널 파일 테이블](../04-unix-io/unix-io-and-kernel-tables.md)
- 다음: [UNIX 특수 파일: Pipe와 FIFO(Named Pipe)](../06-special-files-and-ipc/pipes-fifos-and-filters.md)
- `stat()` 파일 크기 기반 분할 실습: [다중 프로세스 소수 탐색과 Pipe IPC (HW2, HW3)](../99-labs-and-assignments/multiprocess-prime-and-pipe-ipc.md)

[← 이전: UNIX 저수준 I/O](../04-unix-io/unix-io-and-kernel-tables.md) · [US6B 목차](../README.md) · [다음: Pipe와 FIFO →](../06-special-files-and-ipc/pipes-fifos-and-filters.md)
