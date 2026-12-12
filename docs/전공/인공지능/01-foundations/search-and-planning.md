---
title: 상태 공간 탐색과 전문가 시스템
description: 문제 정식화와 상태 공간 그래프, Uninformed Search(BFS, DFS, DLS, IDDFS, UCS), Informed Search(Greedy, A*와 Admissible/Consistent 휴리스틱), MCTS와 UCB, 전문가 시스템 구조와 한계
course: US6A
theme: 01-foundations
order: 1
tags: [Classical-AI, Search, BFS, DFS, A-Star, MCTS, Expert-Systems]
---

# 상태 공간 탐색과 전문가 시스템

데이터에서 패턴을 학습하는 머신러닝 이전의 AI는 문제를 상태와 행동의 공간으로 정의해 해답 경로를 찾는 **탐색(Search)**과, 도메인 지식을 규칙으로 기술해 결론을 도출하는 **전문가 시스템(Expert Systems)**을 중심으로 발전해 왔다. 언뜻 보면 요즘 딥러닝과는 멀어 보이지만, A*의 휴리스틱이나 MCTS의 트리 탐색 구조는 현대 LLM 추론과 계획 알고리즘에서도 그대로 이어진다. 고전 AI의 두 축을 흐름대로 정리해보았다.

---

## 1. 문제 정식화와 상태 공간

현실의 문제를 탐색 알고리즘에 올리려면 먼저 네 가지 요소를 분명하게 정의해 두어야 한다.

- **State (상태)**: 특정 시점의 세계를 나타내는 스냅샷이다. 미로에서는 `(row, col)` 좌표, 8-퍼즐에서는 타일의 현재 배치, 체스에서는 말의 위치와 차례가 상태가 된다.
- **Action (행동)**: 한 상태에서 다른 상태로 이동하는 전이 규칙이다. 미로의 상·하·좌·우 이동처럼 상태에 따라 가능한 행동 집합이 정해진다.
- **Goal (목표)**: 현재 상태가 문제 해결 조건을 만족하는지 판별하는 기준이다.
- **Path Cost ($g(n)$)**: 시작 상태에서 현재 상태 $n$까지 수행한 행동 비용의 합이다.

같은 문제라도 상태를 어떻게 정의하느냐에 따라 탐색 공간의 크기와 난이도가 크게 달라진다.

### Search Tree와 State-Space Graph의 차이
실제 구현할 때 자주 헷갈리는 구분이 하나 있다.
- **State-Space Graph**: 문제에 존재하는 고유한 상태들을 정점(Node)으로, 상태 간 전이를 간선(Edge)으로 나타낸 구조다. 각 상태는 그래프에 한 번만 등장한다.
- **Search Tree**: 시작 상태에서 가능한 행동을 펼치며 동적으로 만들어지는 경로의 나무다. 그래프에 순환(Cycle)이 있으면 같은 상태가 트리의 여러 위치에 반복 등장할 수 있다.

따라서 미로처럼 이전 칸으로 되돌아갈 수 있는 문제에서는 방문 집합(`visited` 또는 Closed Set)을 유지하는 그래프 탐색 방식으로 중복 방문과 무한 루프를 막아야 한다.

### 탐색 비용 분석 기호
알고리즘의 시간·공간 복잡도는 보통 세 기호로 비교한다.
- $b$: 한 노드에서 생성되는 평균 분기 수 (branching factor)
- $d$: 가장 얕은 목표 상태의 깊이
- $m$: 상태 공간(또는 탐색 트리)의 최대 깊이 (순환을 막지 않으면 $\infty$가 될 수 있음)

여기에 네 가지 기준으로 각 알고리즘을 평가한다.
1. **완전성 (Completeness)**: 해가 존재할 때 알고리즘이 반드시 해를 찾는가
2. **최적성 (Optimality)**: 찾은 해가 최소 경로 비용을 보장하는가
3. **시간 복잡도 (Time Complexity)**: 생성하거나 확장하는 노드 수
4. **공간 복잡도 (Space Complexity)**: 메모리에 동시에 유지해야 하는 최대 노드 수

---

## 2. Uninformed Search (정보 없는 탐색)

목표가 어느 방향에 있는지 알려 주는 휴리스틱 정보 없이, 현재까지 발견한 후보 집합(**Frontier**)에서 다음 노드를 꺼내는 순서만으로 탐색하는 계열이다.

### 2.1 BFS (Breadth-First Search)
FIFO 큐(`deque`)를 사용해 시작점에서 가까운 깊이부터 레벨 순서대로 모두 확장한다.

- **완전성**: 분기 수 $b$가 유한하면 해를 반드시 찾는다.
- **최적성**: 모든 간선의 이동 비용이 동일(예: $1$)할 때 처음 발견한 해가 최단 경로다. 간선 비용이 서로 다르면 최단 비용을 보장하지 못한다.
- **시간 복잡도**: 깊이 $d$까지 노드를 확장하므로 $1 + b + b^2 + \dots + b^d = O(b^d)$.
- **공간 복잡도**: 다음 레벨의 프런티어 노드를 모두 큐에 보관해야 하므로 $O(b^d)$.

실전에서는 시간보다 **메모리 한계**가 먼저 발목을 잡는다. 예를 들어 $b = 10$이고 깊이 $d = 12$만 되어도 노드 수가 $10^{12}$개 수준으로 불어나 일반 RAM으로는 감당이 안 된다.

### 2.2 DFS (Depth-First Search)
LIFO 스택(또는 재귀 호출)을 사용해 한 가지 경로를 끝까지 내려간 뒤, 막다른 길에 닿으면 직전 분기점으로 되돌아온다(Backtracking).

- **완전성**: 그래프 탐색에서 상태 공간이 유한하면 완전하지만, 무한히 깊은 가지가 있거나 순환을 막지 못하면 해를 찾지 못할 수 있다.
- **최적성**: 보장하지 않는다. 깊이 2에 최단 해가 있어도 왼쪽 가지의 깊이 50짜리 해를 먼저 발견하면 그대로 종료한다.
- **시간 복잡도**: 최악의 경우 최대 깊이 $m$까지 탐색해 $O(b^m)$.
- **공간 복잡도**: 현재 내려온 경로와 각 분기의 형제 노드만 유지하면 되므로 $O(bm)$ (방문 집합을 두는 그래프 DFS는 방문한 상태 수에 비례).

### 2.3 DLS와 IDDFS
DFS의 적은 메모리 사용량과 BFS의 완전성·최적성을 함께 챙기려고 나온 변형이다.

- **Depth-Limited Search (DLS)**: DFS에 최대 깊이 제한 $l$을 둔다. 무한 루프는 막지만 실제 해가 $l$보다 깊으면 해를 놓친다.
- **Iterative Deepening DFS (IDDFS)**: 깊이 제한 $l$을 $0, 1, 2, \dots$로 하나씩 늘려 가며 DLS를 반복 수행한다.
  - 얼핏 보면 앞선 레벨의 노드를 매번 다시 펼쳐 비효율적일 것 같지만, 트리에서는 노드 대부분이 가장 깊은 레벨에 몰려 있어 총 확장 노드 수는 대략 $d b + (d-1) b^2 + \dots + 1 \cdot b^d = O(b^d)$로 BFS와 점근적 시간 복잡도가 같다.
  - 그러면서 메모리는 DFS 수준인 **$O(bd)$**만 쓰고 동일 비용 기준 완전성과 최적성까지 확보한다.

### 2.4 Uniform-Cost Search (UCS)
도로별 주행 거리처럼 간선마다 이동 비용이 다를 때는 깊이가 아니라 시작점부터의 **누적 실제 비용 $g(n)$이 가장 작은 노드**부터 우선순위 큐(Min-Heap)로 꺼내 확장한다.

구현할 때 하나 주의할 지점이 있다. BFS는 노드를 큐에 *넣는 시점*에 목표 여부를 검사해도 동일 비용 최단 경로가 보장되지만, UCS는 우선순위 큐에서 *꺼내는(pop) 시점*에 목표를 검사해야 한다. 먼저 발견된 목표 경로보다 나중에 더 저렴한 우회 경로가 발견될 수 있기 때문이다. 모든 간선 비용이 양수($\ge \epsilon > 0$)이면 완전성과 최적성을 모두 보장한다.

---

## 3. Informed Search (정보 있는 탐색)

정보 없는 탐색은 목표가 어느 쪽에 있든 사방으로 똑같이 노드를 펼치기 때문에 불필요한 확장이 많다. 여기에 도메인 지식을 활용해 현재 노드 $n$에서 목표까지 남은 비용을 추정하는 **Heuristic 함수 $h(n)$**를 추가하면 탐색 범위를 크게 줄일 수 있다. 예를 들어 4방향 격자 미로에서는 벽을 무시한 맨해튼 거리 $h(n) = |r_n - r_g| + |c_n - c_g|$를, 유클리드 평면 경로 탐색에서는 직선 거리 $\sqrt{(x_n - x_g)^2 + (y_n - y_g)^2}$를 쓴다.

### 3.1 Greedy Best-First Search
평가 함수로 $f(n) = h(n)$만 써서 목표에 가장 가까워 보이는 노드부터 확장한다. 목표 쪽으로 빠르게 다가갈 수는 있지만 지금까지 지불한 비용 $g(n)$을 완전히 무시하므로, 목표 근처에 큰 벽이 가로막고 있으면 막다른 길로 깊이 들어갔다가 돌아 나오게 되어 **최적해를 보장하지 못한다**.

### 3.2 A* Search
그래서 지금까지의 실제 누적 비용 $g(n)$과 앞으로 남을 추정 비용 $h(n)$을 합한 값으로 노드를 평가한다.

$$
f(n) = g(n) + h(n)
$$

A\*는 특수한 경우로 다른 탐색 알고리즘을 품고 있다. $h(n) = 0$이면 UCS와 같아지고, $g(n)$을 떼어내면 Greedy Best-First Search가 된다.

### 3.3 Admissible과 Consistent 조건
A\*가 최적해를 보장하려면 휴리스틱 $h(n)$이 다음 두 조건을 지켜야 한다.

1. **Admissible (과대평가 금지)**: 모든 상태 $n$에서 $h(n)$은 실제 남은 최단 비용 $h^*(n)$보다 크지 않아야 한다.
   $$
   0 \le h(n) \le h^*(n)
   $$
   만약 실제 최적 경로 위의 어떤 노드 $n$에서 $h(n)$을 실제보다 크게 잡으면 $f(n) = g(n) + h(n)$이 부풀어 올라 우선순위 큐 뒤로 밀린다. 그사이 비용이 더 비싼 비최적 목표 $G_{\text{sub}}$가 먼저 pop되어 잘못 종료할 수 있다.
2. **Consistent (일관성 / 삼각부등식)**: 모든 인접 노드 $n'$과 간선 비용 $c(n, n')$에 대해 다음을 만족해야 한다.
   $$
   h(n) \le c(n, n') + h(n')
   $$
   양변에 $g(n)$을 더하면 $f(n) = g(n) + h(n) \le g(n) + c(n, n') + h(n') = f(n')$이 되어 경로를 따라 내려갈수록 $f$ 값이 단조 증가한다. 덕분에 그래프 탐색에서 한 번 pop된 노드는 이미 최단 비용이 확정되어 다시 열 필요가 없다. 모든 Consistent 휴리스틱은 자동으로 Admissible하다.

### 3.4 Python 우선순위 큐 구현 예제
파이썬 `heapq`는 큐 안에 이미 들어 있는 항목의 우선순위를 직접 수정(decrease-key)하는 연산을 지원하지 않는다. 더 짧은 경로를 찾았을 때 새 튜플을 `heappush`해 두고, `heappop` 시점에 최신 `g_score`와 맞지 않는 낡은 항목(Stale Entry)을 건너뛰는 패턴으로 구현해보았다.

```python
import heapq

def a_star(start, goal, neighbors_fn, heuristic_fn):
    g_score = {start: 0}
    parent = {}
    # (f_score, g_score, state)
    heap = [(heuristic_fn(start, goal), 0, start)]

    while heap:
        _, curr_g, curr = heapq.heappop(heap)
        if curr_g != g_score.get(curr):
            continue  # 이미 더 짧은 비용으로 갱신된 낡은 항목 제외

        if curr == goal:
            return reconstruct_path(parent, start, goal), curr_g

        for nxt, step_cost in neighbors_fn(curr):
            cand_g = curr_g + step_cost
            if cand_g < g_score.get(nxt, float("inf")):
                g_score[nxt] = cand_g
                parent[nxt] = curr
                f_score = cand_g + heuristic_fn(nxt, goal)
                heapq.heappush(heap, (f_score, cand_g, nxt))

    return None, float("inf")
```

실제 $20 \times 20$ 미로에서 BFS, DFS, A\*의 경로 길이와 확장 노드 수를 돌려 비교한 기록은 [미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping](../07-labs-and-case-studies/maze-search-and-early-stopping.md)에 정리해두었다.

---

## 4. MCTS (Monte Carlo Tree Search)

바둑처럼 한 수마다 가능한 분기 수 $b$가 수백 개에 달하고 믿을 만한 휴리스틱 함수를 손으로 설계하기도 어려운 게임에서는 A\*로 전체 트리를 펼칠 수 없다. **MCTS**는 주어진 계산 예산 안에서 무작위 시뮬레이션(Rollout)을 반복하며 통계적으로 유망한 가지를 비대칭적으로 깊게 파고든다.

### 4.1 4단계 반복 구조
1. **Selection (선택)**: 루트에서 시작해 트리 정책(보통 UCB)을 따라 아직 덜 탐색된 리프 노드까지 내려간다.
2. **Expansion (확장)**: 선택한 리프 노드에서 아직 트리에 추가되지 않은 자식 행동 하나를 노드로 생성한다.
3. **Simulation (Rollout)**: 확장한 노드에서 게임 종료까지 빠른 기본 정책(또는 무작위 수)으로 끝까지 진행해 승패나 보상 값을 얻는다.
4. **Backpropagation (역전파)**: 얻은 결과를 방금 내려온 경로 위의 모든 조상 노드에 되돌려 방문 횟수 $n_j$와 누적 보상을 갱신한다.

### 4.2 UCB (Upper Confidence Bound)
Selection 단계에서 이미 승률이 좋은 수만 반복하는 **Exploitation(활용)**과 아직 충분히 확인하지 못한 수를 시도하는 **Exploration(탐색)** 사이의 균형을 잡는 식이다.

$$
\text{UCB}_j = \bar{X}_j + C \sqrt{\frac{\ln n}{n_j}}
$$

- $\bar{X}_j$: 자식 노드 $j$의 평균 보상(활용 항). 승률이 높을수록 커진다.
- $C\sqrt{\frac{\ln n}{n_j}}$: 불확실성 보너스(탐색 항). 부모 총 방문 수 $n$은 커지는데 자식 $j$의 방문 수 $n_j$가 작게 유지되면 값이 커져 해당 노드를 다시 선택하게 만든다.
- $C$: 탐색 비중을 조절하는 상수(보통 $\sqrt{2}$를 기준값으로 쓴다).

반복 횟수가 $i$, 트리 평균 깊이가 $d$, rollout 길이가 $t$라면 시간 복잡도는 대략 $O(i(d+t))$, 공간 복잡도는 매 반복마다 노드가 최대 하나씩 늘어나므로 $O(i)$로 예산에 맞춰 제어할 수 있다. 이 트리 탐색 구조는 현대 LLM 추론 단계에서 여러 사고 경로를 평가·확장하는 [Test-Time Scaling](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)에서도 그대로 응용된다.

---

## 5. 탐색 알고리즘 비교

앞에서 다룬 알고리즘들의 특성을 한 표로 비교해보았다.

| 알고리즘 | 활용 정보 | 완전성 | 최적성 | 시간 복잡도 | 공간 복잡도 | 주요 한계 |
|---|---|---|---|---|---|---|
| **BFS** | 없음 | 보장 (유한 $b$) | 동일 비용 시 보장 | $O(b^d)$ | $O(b^d)$ | 깊이 증가 시 메모리 폭증 |
| **DFS** | 없음 | 유한 그래프 시 보장 | 미보장 | $O(b^m)$ | $O(bm)$ | 무한 가지, 비최적 경로 |
| **DLS** | 깊이 제한 $l$ | $l \ge d$일 때만 | 미보장 | $O(b^l)$ | $O(bl)$ | 해 깊이 $d$를 미리 알기 어려움 |
| **IDDFS** | 반복 깊이 제한 | 보장 (유한 $b$) | 동일 비용 시 보장 | $O(b^d)$ | $O(bd)$ | 상위 레벨 중복 확장 |
| **UCS** | 누적 비용 $g(n)$ | 보장 (양수 비용) | 보장 | 비용 기반 | 비용 기반 | 저렴한 간선이 많으면 확장 증가 |
| **Greedy** | 휴리스틱 $h(n)$ | 유한 그래프 시 | 미보장 | 최악 $O(b^m)$ | 최악 $O(b^m)$ | 지역적 유혹으로 우회 경로 선택 |
| **A\*** | $g(n) + h(n)$ | 보장 | Admissible 시 보장 | 휴리스틱 품질 의존 | 지수적 증가 가능 | 메모리 소모, $h(n)$ 설계 필요 |
| **MCTS** | Rollout 통계 보상 | 예산 내 근사 | 극한 시 수렴 | $O(i(d+t))$ | $O(i)$ | Rollout 품질 및 계산 시간 의존 |

---

## 6. 전문가 시스템 (Expert Systems)

탐색이 행동 순서를 찾는 절차라면, **전문가 시스템**은 특정 분야의 전문가 지식을 명시적인 사실(Fact)과 규칙(`IF 조건 THEN 결론`)으로 데이터베이스화해 추론하는 방식이다.

### 6.1 시스템 구성 요소
- **Knowledge Base (지식 베이스)**: 도메인의 사실, 규칙, 경험적 휴리스틱을 저장한다.
- **Inference Engine (추론 엔진)**: 지식 베이스의 규칙을 사실에 매칭해 새 결론을 도출한다.
- **User Interface**: 사용자의 관측값·질문을 입력받고 결과를 출력한다.
- **Explanation Facility (설명 기능)**: 결론에 도달하기까지 어떤 사실과 규칙을 순서대로 적용했는지 근거 경로를 보여 준다.

### 6.2 추론 방향: Forward Chaining vs Backward Chaining
- **Forward Chaining (전방 추론, 데이터 주도)**: 현재 관측된 사실에서 출발해 조건이 맞는 규칙을 연쇄적으로 발화시켜 새로운 사실을 늘려 나가며 결론에 도달한다. 실시간 모니터링이나 설정 자동화에 잘 맞는다.
- **Backward Chaining (후방 추론, 목표 주도)**: 검증하려는 가설 결론(예: `"환자가 A 감염증인가"`)을 먼저 세우고, 그 결론을 도출하는 규칙의 전제 조건이 성립하는지 역으로 확인해 나간다. 불필요한 질문 없이 필요한 사실만 물어볼 수 있어 진단 시스템에 적합하다.

### 6.3 불확실성 처리와 대표 사례
현실의 관측과 규칙은 참·거짓으로 딱 떨어지지 않는 경우가 많기 때문에 세 가지 불확실성 표현 기법이 도입되었다.
- **Certainty Factor (확신도)**: 규칙과 사실에 믿음의 정도를 수치로 부여한다. 혈액 감염 진단 및 항생제 처방 시스템 **MYCIN**이 대표적이다.
- **Probabilistic Reasoning**: 베이즈 정리를 이용해 새로운 증거가 들어올 때마다 가설의 확률을 갱신한다.
- **Fuzzy Logic**: `"고열이다"`, `"속도가 빠르다"`처럼 경계가 모호한 개념을 $0$과 $1$ 사이의 연속적인 소속도로 표현한다.

그 외 화학 분자 구조 추론 시스템 **DENDRAL**, 컴퓨터 하드웨어 구성 시스템 **XCON** 등이 좁은 전문 도메인에서 실용적 성과를 거두었다.

### 6.4 규칙 기반 AI의 구조적 한계
하지만 이 방식은 실세계 문제 전반으로 넓히기에는 분명한 한계가 있었다.
1. **Knowledge Acquisition Bottleneck (지식 획득 병목)**: 도메인 전문가의 암묵적 판단 과정을 빠짐없이 `IF-THEN` 규칙으로 뽑아 문서화하는 비용이 지나치게 크다. 이미지 인식이나 자연어 이해처럼 규칙으로 적는 것 자체가 불가능한 영역에는 손도 대기 어렵다.
2. **Brittleness(취약성)와 유지보수 비용**: 규칙 수가 수천 개를 넘어가면 규칙끼리 서로 충돌하고, 정의되지 않은 예외 입력이 들어올 때 유연하게 대처하지 못한다.

결국 규칙을 사람이 직접 적는 대신 데이터에서 함수 자체를 학습하는 [고전 머신러닝 알고리즘과 학습 패러다임](./classical-ml-paradigms.md)으로 중심이 이동했다. 한편 전문가 시스템이 기본 제공하던 결론 근거 추적 기능은 딥러닝의 불투명성이 커지면서 [XAI (Explainable AI)](../06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md)와 [Neuro-Symbolic AI](../08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md)에서 다시 중요한 주제로 다뤄지고 있다.

---

### 관련 문서
- 실습: [미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping (ASN2, ASN3)](../07-labs-and-case-studies/maze-search-and-early-stopping.md)
- 다음: [고전 머신러닝 알고리즘과 학습 패러다임](./classical-ml-paradigms.md)
- MCTS의 LLM 추론 응용: [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)
- 현대 신경망과 기호 추론의 결합: [규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators](../08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md)

[US6A 목차](../README.md) · [다음: 고전 머신러닝 →](./classical-ml-paradigms.md)
