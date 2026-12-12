---
title: 미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping (ASN2, ASN3)
description: 20×20 복잡 미로에서 BFS·DFS·A*의 구현 세부사항·휴리스틱 검증·확장 노드 수 분석(ASN2)과, MNIST 신경망에서 검증 손실 역전으로 과적합을 감지하고 조기 종료한 실험 기록(ASN3)
course: US6A
theme: 07-labs-and-case-studies
order: 19
tags: [Lab, ASN2, ASN3, BFS, DFS, A-Star, Early-Stopping, PyTorch]
---

# 미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping (ASN2, ASN3)

[상태 공간 탐색](../01-foundations/search-and-planning.md)과 [신경망의 계산, 역전파, 과적합](../02-deep-learning/neural-nets-and-backprop.md) 이론을 코드로 직접 구현해 동작과 수치를 확인해 본 두 과제(`ASN2`, `ASN3`)의 기록을 정리해보았다.

---

## 1. 20×20 복잡 미로에서의 BFS, DFS, A* 비교 (ASN2)

### 1.1 문제 설정과 상태 공간
$20 \times 20$ 격자(`COMPLEX_MAZE`)에서 시작점 `S (0, 0)`부터 목표점 `G (19, 19)`까지 벽(`1`)을 피해 상·하·좌·우 4방향(`DIRECTIONS = [(-1, 0), (1, 0), (0, -1), (0, 1)]`)으로 이동하는 경로를 찾는 과제다. 모든 이동 비용은 `1`로 같고, 각 알고리즘의 성능을 **경로 길이(Path Length)**와 **확장 노드 수(Nodes Expanded)** 두 지표로 비교했다.

### 1.2 BFS 구현
FIFO 큐(`collections.deque`)로 시작점에서 가까운 칸부터 레벨 순서대로 확장했다. 그래프 순환 때문에 같은 칸을 되돌아가며 반복 방문하지 않도록 `visited` 집합을 두었고, 이웃을 큐에 넣는 시점에 방문 표시를 함께 기록해 중복 삽입을 막았다.

```python
from collections import deque

def bfs(start, goal, maze):
    visited = {start}
    parent = {}
    queue = deque([start])
    expanded = 0

    while queue:
        current = queue.popleft()
        expanded += 1
        if current == goal:
            return reconstruct_path(parent, start, goal), expanded

        for neighbor in get_neighbors(current, maze):
            if neighbor not in visited:
                visited.add(neighbor)
                parent[neighbor] = current
                queue.append(neighbor)

    return None, expanded
```

### 1.3 DFS 구현과 스택 순서 처리
LIFO 스택(파이썬 리스트)을 썼는데, 구현할 때 사소하지만 놓치기 쉬운 지점이 하나 있었다. `get_neighbors`가 돌려주는 `[상, 하, 좌, 우]` 순서를 그대로 스택에 push하면 가장 마지막에 들어간 `우`부터 pop되어 방향 우선순위가 거꾸로 뒤집힌다. 의도한 방향 순서대로 탐색하려면 `reversed(get_neighbors(...))`로 뒤집어서 push해야 한다.

```python
def dfs(start, goal, maze):
    visited = {start}
    parent = {}
    stack = [start]
    expanded = 0

    while stack:
        current = stack.pop()
        expanded += 1
        if current == goal:
            return reconstruct_path(parent, start, goal), expanded

        for neighbor in reversed(get_neighbors(current, maze)):
            if neighbor not in visited:
                visited.add(neighbor)
                parent[neighbor] = current
                stack.append(neighbor)

    return None, expanded
```

### 1.4 A* 구현과 휴리스틱·우선순위 큐 처리
4방향 격자에서 대각선 이동이 없으므로 휴리스틱으로 맨해튼 거리 $h(p, g) = |r_p - r_g| + |c_p - c_g|$를 썼다. 벽을 모두 없앴을 때의 최소 이동 칸 수와 같아 실제 남은 비용을 절대 과대평가하지 않고(**Admissible**), 한 칸 움직일 때 비용은 $+1$이고 맨해튼 거리는 최대 $-1$만 줄어 $h(n) \le 1 + h(n')$도 항상 성립한다(**Consistent**).

파이썬 `heapq`는 큐 안에 이미 들어간 노드의 우선순위를 직접 낮추는 연산(decrease-key)을 지원하지 않는다. 그래서 더 짧은 `new_cost`를 찾았을 때 새 튜플을 `heappush`해 두고, `heappop`할 때 현재 최단 비용 `g_score.get(current)`와 다르면 낡은 항목(Stale Entry)으로 보고 건너뛰게 구현했다.

```python
import heapq

def a_star(start, goal, maze):
    parent = {}
    g_score = {start: 0}
    queue = [(manhattan_distance(start, goal), 0, start)]
    expanded = 0

    while queue:
        _, current_cost, current = heapq.heappop(queue)
        if current_cost != g_score.get(current):
            continue

        expanded += 1
        if current == goal:
            return reconstruct_path(parent, start, goal), expanded

        for neighbor in get_neighbors(current, maze):
            new_cost = current_cost + 1
            if new_cost < g_score.get(neighbor, float("inf")):
                g_score[neighbor] = new_cost
                parent[neighbor] = current
                priority = new_cost + manhattan_distance(neighbor, goal)
                heapq.heappush(queue, (priority, new_cost, neighbor))

    return None, expanded
```

### 1.5 실행 결과와 수치 해석
실제로 `HW_2.py`를 돌려본 결과는 다음과 같았다.

```text
=============================================
Algorithm    | Path Length  | Nodes Expanded
---------------------------------------------
BFS          | 45           | 54
DFS          | 45           | 45
A*           | 45           | 47
```

숫자만 보면 의외로 보이는 대목이 있는데, 두 가지로 나누어 해석할 수 있다.
1. **A\* vs BFS (`47` vs `54`)**: 둘 다 최단 경로 길이 `45`를 찾았지만, A\*가 맨해튼 거리 휴리스틱 덕분에 목표에서 멀어지는 분기 7칸을 열지 않고 지나갔다.
2. **DFS가 `45`칸으로 가장 적게 확장된 이유**: 표만 보고 "DFS가 A\*보다 낫네"라고 오해하면 곤란하다. `COMPLEX_MAZE`는 시작점에서 목표까지 우측·하단으로 이어지는 외길 비중이 높았고, DFS의 방향 우선순위와 정답 분기가 운 좋게 맞아떨어져 백트래킹 없이 한 번에 뚫고 지나간 것뿐이다. 분기 방향이 반대였거나 넓은 빈 공간이 섞인 미로였다면 DFS는 최단 경로(`45`)를 보장하지 못하고 한참 돌아갔을 것이다.

---

## 2. MNIST Early Stopping 실험 (ASN3)

### 2.1 실험 목적과 종료 조건
신경망 학습에서 `Train Loss`는 계속 떨어지는데 `Val Loss`가 반등하기 시작하는 과적합 시점을 코드로 잡아내 자동으로 멈추는 실험이다. PyTorch로 MNIST 분류 모델을 돌리면서 매 에포크마다 학습 손실과 검증 손실을 기록하고, `Val Loss > Train Loss`로 역전되는 순간 Early Stopping을 걸어 보았다.

### 2.2 실행 로그와 손실 곡선
실습 노트북(`HW3_Early Stop.ipynb`)을 돌려 확인한 로그와 곡선은 다음과 같다.

```text
Epoch [4] Train Loss: 0.4775, Val Loss: 0.3958
Epoch [5] Train Loss: 0.4416, Val Loss: 0.4362
Epoch [6] Train Loss: 0.4305, Val Loss: 0.4038
Epoch [7] Train Loss: 0.4450, Val Loss: 0.3811
Epoch [8] Train Loss: 0.4040, Val Loss: 0.3762
Epoch [9] Train Loss: 0.4037, Val Loss: 0.4260

[Early Stopping] Triggered at Epoch 9!
Reason: Val Loss (0.4260) > Train Loss (0.4037)

Final Test Accuracy: 92.72%
```

![MNIST Epoch 9에서 Early Stopping이 발동된 학습·검증 손실 곡선](../assets/hw3-early-stopping.png)

### 2.3 그래프에서 짚어 볼 두 가지 실전 주의점

1. **초반 에포크에서 `Val Loss`가 `Train Loss`보다 낮은 이유**  
   그래프를 보면 Epoch 1~8 구간 전체에서 주황 선(`Val Loss`)이 파란 선(`Train Loss`) 아래에 깔려 있다. 처음 보면 이상해 보이지만 두 가지 이유 때문에 꽤 흔하게 나타나는 현상이다.
   - 학습 중에는 Dropout 같은 정규화가 켜져 일부 뉴런이 꺼진 불리한 상태로 손실을 재지만, 검증(`model.eval()`)에서는 모든 뉴런이 다 켜진다.
   - `Train Loss`는 한 에포크 안에서 아직 덜 학습된 초반 배치부터 후반 배치까지의 평균이고, `Val Loss`는 해당 에포크 업데이트가 전부 끝난 뒤 더 좋아진 가중치로 평가한 값이다.

2. **종료 시점 가중치 vs 최저 검증 손실 체크포인트와 `patience`**  
   로그를 다시 보면 최저 검증 손실은 **`Epoch 8` (`0.3762`)**이었고, `Epoch 9`에서는 `0.4260`으로 이미 손실이 나빠진 뒤였다. 실전 학습 루프에서는 아래처럼 최저 검증 손실 시점의 가중치를 `copy.deepcopy`로 따로 저장해 두고, Epoch 5(`0.3958 → 0.4362`) 같은 일시적 튐에 섣불리 멈추지 않도록 `patience` 카운터를 함께 두는 편이 안전하다.

```python
import copy

best_val_loss = float("inf")
best_state = None
wait = 0
patience = 3

for epoch in range(1, max_epochs + 1):
    train_loss = train_one_epoch(model, train_loader, optimizer, criterion)
    val_loss = evaluate(model, val_loader, criterion)

    if val_loss < best_val_loss:
        best_val_loss = val_loss
        best_state = copy.deepcopy(model.state_dict())
        wait = 0
    else:
        wait += 1
        if wait >= patience:
            print(f"Early stopping at epoch {epoch} (best val_loss={best_val_loss:.4f})")
            break

model.load_state_dict(best_state)
```

---

### 관련 문서
- 탐색 이론: [상태 공간 탐색과 전문가 시스템](../01-foundations/search-and-planning.md)
- 과적합·정규화 이론: [신경망의 계산, 역전파, 과적합](../02-deep-learning/neural-nets-and-backprop.md)
- 다음 실습: [PACS 도메인 일반화 실험: Photo → Sketch 17.3% → 52.18% (ASN4)](./pacs-ood-domain-generalization.md)

[← 이전: AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md) · [US6A 목차](../README.md) · [다음: PACS OOD 실험 →](./pacs-ood-domain-generalization.md)
