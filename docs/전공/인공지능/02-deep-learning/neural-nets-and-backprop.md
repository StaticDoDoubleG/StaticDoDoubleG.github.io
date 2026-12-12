---
title: 신경망의 계산, 역전파, 과적합
description: 퍼셉트론과 XOR의 선형 분리 한계, MLP와 비선형 활성화 함수, MSE·Cross-Entropy 수치 안정성, 2층 신경망 연쇄법칙 역전파 전개, SGD·Momentum·Adam, 과적합과 L1·L2·Dropout·Early Stopping
course: US6A
theme: 02-deep-learning
order: 3
tags: [Deep-Learning, Perceptron, MLP, Backpropagation, Optimizer, Regularization, PyTorch]
---

# 신경망의 계산, 역전파, 과적합

고전 머신러닝에서는 사람이 입력 특징을 먼저 가공해 주어야 했다면, 신경망은 선형 변환과 비선형 활성화 함수를 여러 층으로 쌓아 **특징 추출과 최종 예측을 하나의 미분 가능한 계산 그래프로 동시에 학습**한다. 퍼셉트론의 선형 한계에서 출발해 역전파, 옵티마이저, 과적합 억제까지 딥러닝 학습의 기본 사이클을 정리해보았다.

---

## 1. 퍼셉트론과 XOR 문제의 한계

인공 뉴런(퍼셉트론)은 입력 벡터 $x \in \mathbb{R}^d$에 가중치 $w \in \mathbb{R}^d$를 내적하고 편향(Bias) $b$를 더한 뒤 활성화 함수 $f$를 적용한다.

$$
z = w^T x + b, \qquad a = f(z)
$$

기하학적으로 $w^T x + b = 0$은 입력 공간을 둘로 나누는 하나의 직선(초평면)이다.

| 입력 $(x_1, x_2)$ | AND | OR | XOR |
|---:|---:|---:|---:|
| $(0, 0)$ | $0$ | $0$ | $0$ |
| $(0, 1)$ | $0$ | $1$ | $1$ |
| $(1, 0)$ | $0$ | $1$ | $1$ |
| $(1, 1)$ | $1$ | $1$ | $0$ |

2차원 평면에 네 점을 찍어 보면 AND와 OR은 직선 하나로 $0$과 $1$을 깔끔하게 나눌 수 있다. 그러나 XOR은 $(0, 0), (1, 1)$이 $0$이고 대각선 반대편 $(0, 1), (1, 0)$이 $1$이라 **직선 하나로는 어떻게 그어도 분리되지 않는다**. 단층 퍼셉트론의 구조적 한계다.

---

## 2. MLP와 비선형 활성화 함수

입력층과 출력층 사이에 은닉층(Hidden Layer)을 쌓아 이 한계를 푼 구조가 **MLP (Multi-Layer Perceptron)**다. 예를 들어 XOR은 은닉 뉴런 2개로 두 개의 직선 경계(OR, NAND)를 먼저 만든 뒤, 출력층에서 이를 결합(AND)하면 정확히 분리된다.

### 활성화 함수가 빠지면 생기는 일
은닉층을 여러 개 쌓더라도 활성화 함수 없이 선형 변환만 연속 적용하면 결국 하나의 선형식으로 축약된다.

$$
y = W_2(W_1 x + b_1) + b_2 = (W_2 W_1)x + (W_2 b_1 + b_2) = W_{\text{eff}} x + b_{\text{eff}}
$$

즉 비선형 활성화 함수가 없으면 100층을 쌓아도 단층 선형 모델과 표현력이 완전히 같다(행렬 곱셈만 비싸게 하는 꼴이다).

### 주요 활성화 함수와 미분 특성

| 함수 | 수식 | 출력 범위 | 도함수 및 실전 특성 |
|---|---|---|---|
| **Step** | $\mathbb{I}(x \ge 0)$ | $\{0, 1\}$ | 불연속, 거의 모든 구간에서 미분 $0$ → 경사하강법 불가 |
| **Sigmoid** | $\sigma(x) = \frac{1}{1+e^{-x}}$ | $(0, 1)$ | $\sigma'(x)=\sigma(x)(1-\sigma(x)) \le 0.25$. 양 끝에서 포화(Saturation)되어 기울기 소실 유발 |
| **Tanh** | $\frac{e^x - e^{-x}}{e^x + e^{-x}}$ | $(-1, 1)$ | $0$ 중심이라 Sigmoid보다 수렴에 유리하나, 큰 절댓값에서 여전히 포화 발생 |
| **ReLU** | $\max(0, x)$ | $[0, \infty)$ | $x > 0$에서 도함수가 $1$로 유지되어 깊은 신경망 학습에 유리. $x \le 0$에 갇히면 기울기가 $0$이 되는 **Dead ReLU** 발생 가능 |
| **Softmax** | $\frac{e^{z_i}}{\sum_j e^{z_j}}$ | $(0, 1)$, 합 $=1$ | 다중 클래스 출력층에서 로짓 벡터를 확률 분포로 변환 |

---

## 3. 손실 함수 (Loss Functions)

### 3.1 MSE (회귀)
$$
\text{MSE} = \frac{1}{n}\sum_{i=1}^{n}(y_i - \hat{y}_i)^2
$$
오차가 클수록 제곱에 비례해 기울기가 커지므로 큰 오차를 빠르게 줄이지만, 이상치(Outlier)에 민감하게 흔들린다.

### 3.2 Cross-Entropy (분류)
다중 클래스 분류에서 정답이 원-핫 벡터 $y$이고 예측 확률이 $\hat{p} = \text{Softmax}(z)$일 때 손실은 다음과 같다.

$$
L_{\text{CE}} = -\sum_{c=1}^{C} y_c \log \hat{p}_c = -\log \hat{p}_{\text{true}}
$$

정답 클래스 확률이 $\hat{p}_{\text{true}} = 0.95$이면 $-\log(0.95) \approx 0.05$로 손실이 작고, $\hat{p}_{\text{true}} = 0.01$이면 $-\log(0.01) \approx 4.61$로 큰 페널티가 걸린다.

**수치 안정성 (Log-Sum-Exp 트릭)**: 직접 구현할 때 Softmax를 먼저 계산하고 `log`를 씌우면 로짓 $z_i$가 클 때 $e^{z_i}$가 오버플로우(`inf`)되거나 확률이 `0`으로 언더플로우되어 `log(0) = -inf`가 터질 수 있다. 그래서 실제 프레임워크(`nn.CrossEntropyLoss`)는 Softmax와 Log를 합쳐 최댓값 $m = \max_j z_j$를 빼서 계산한다.

$$
\log \text{Softmax}(z)_i = (z_i - m) - \log \sum_j e^{z_j - m}
$$

---

## 4. Forward Pass와 Backpropagation

**Forward Pass**는 입력 $x$에서 층을 순서대로 통과시켜 출력 $\hat{y}$와 손실 $L$을 계산하며, 역전파에 필요한 중간 값들을 저장한다. **Backpropagation**은 출력층에서 입력층 방향으로 미적분의 **Chain Rule(연쇄법칙)**을 적용해 각 파라미터에 대한 기울기를 구하는 절차다.

### 2층 신경망의 연쇄법칙 전개
은닉층 $z_1 = W_1 x + b_1,\; a_1 = f(z_1)$과 출력층 $z_2 = W_2 a_1 + b_2,\; \hat{y} = \text{Softmax}(z_2)$에 Cross-Entropy 손실 $L$을 적용한 경우를 전개해보았다.

1. 출력층 로짓에 대한 기울기(Softmax와 Cross-Entropy가 만나면 식이 깔끔하게 정리된다):
   $$
   \delta_2 = \frac{\partial L}{\partial z_2} = \hat{y} - y
   $$
2. 출력층 가중치 $W_2$ 기울기:
   $$
   \frac{\partial L}{\partial W_2} = \delta_2 a_1^T
   $$
3. 은닉층으로 오차 전파(가중치 전치 행렬 $W_2^T$와 활성화 도함수 $f'(z_1)$ 곱셈):
   $$
   \delta_1 = \frac{\partial L}{\partial z_1} = (W_2^T \delta_2) \odot f'(z_1)
   $$
4. 입력층 가중치 $W_1$ 기울기:
   $$
   \frac{\partial L}{\partial W_1} = \delta_1 x^T
   $$

층이 아무리 많아져도 각 층은 뒤에서 넘어온 상류 기울기(Upstream Gradient)에 자기 층의 국소 미분(Local Gradient)을 곱해 앞 층으로 넘기는 똑같은 패턴을 반복한다.

---

## 5. 최적화 알고리즘 (Optimizers)

기울기 $g_t = \nabla_\theta L(\theta_t)$를 구하면 옵티마이저가 학습률 $\eta$로 파라미터를 갱신한다.

### 5.1 Batch GD vs Mini-batch SGD
- **Batch Gradient Descent**: 전체 데이터셋으로 기울기를 한 번 계산해 갱신한다. 방향은 안정적이지만 대용량 데이터에서 한 번 갱신하는 비용이 너무 크다.
- **Mini-batch SGD**: 작은 배치(예: 32, 64, 128개) 단위로 빠르게 갱신한다. 배치 표본에 따른 기울기 노이즈가 섞이지만, 오히려 얕은 지역 최솟값이나 안장점에서 빠져나오는 데 도움이 된다.

### 5.2 Momentum과 Adam
- **SGD with Momentum**: 이전 기울기 이동 방향을 관성 속도 $v_t$로 누적해 진동을 줄이고 완만한 골짜기에서 가속한다.
  $$
  v_t = \beta v_{t-1} + g_t, \qquad \theta_{t+1} = \theta_t - \eta v_t
  $$
- **Adam (Adaptive Moment Estimation)**: 기울기의 1차 모멘트(평균, 관성) $m_t$와 2차 모멘트(제곱 평균, 파라미터별 스케일) $v_t$를 모두 지수 이동 평균으로 추적한다.
  $$
  m_t = \beta_1 m_{t-1} + (1 - \beta_1) g_t, \qquad v_t = \beta_2 v_{t-1} + (1 - \beta_2) g_t^2
  $$
  초기 $0$ 편향을 보정한 $\hat{m}_t = \frac{m_t}{1 - \beta_1^t}$, $\hat{v}_t = \frac{v_t}{1 - \beta_2^t}$로 파라미터마다 적응적 보폭을 적용한다.
  $$
  \theta_{t+1} = \theta_t - \eta \frac{\hat{m}_t}{\sqrt{\hat{v}_t} + \epsilon}
  $$
  초기 수렴이 빠르고 학습률 튜닝 부담이 적어 딥러닝 실무에서 기본 옵티마이저로 널리 쓰인다(L2 정규화를 올바르게 분리한 **AdamW**가 Transformer 학습에서는 사실상 표준이다).

### PyTorch 학습 루프 예제
```python
for x_batch, y_batch in train_loader:
    optimizer.zero_grad()          # 직전 배치의 누적 기울기 초기화
    logits = model(x_batch)        # Forward pass (로짓 출력)
    loss = criterion(logits, y_batch)  # CrossEntropyLoss 내부에서 LogSoftmax 적용
    loss.backward()                # Backpropagation으로 .grad 계산
    optimizer.step()               # 파라미터 갱신
```

`optimizer.zero_grad()`를 빼먹으면 PyTorch가 기울기를 덮어쓰지 않고 계속 더해 버린다(의도적으로 Gradient Accumulation을 하는 게 아니라면 매 반복마다 꼭 초기화해 줘야 한다).

---

## 6. 과적합 (Overfitting)과 정규화 기법

신경망은 파라미터 수가 많아 학습이 길어질수록 학습 데이터의 일반 패턴 외에 노이즈까지 외워버리기 쉽다.

![학습 손실과 검증 손실 곡선 분기](../assets/train-val-loss-curve.png)

위 실습 곡선을 보면 초반 1~3 에포크까지는 학습 손실과 검증 손실이 나란히 떨어지지만, Epoch 3 이후부터는 학습 손실만 계속 줄고 검증 손실은 정체하거나 오히려 올라간다. 이 간극이 벌어지는 지점이 과적합 신호다.

이를 제어하는 대표적인 정규화 기법 네 가지를 정리해보았다.
1. **L1 Regularization**: 손실에 $\lambda \sum |w_i|$를 더한다. 기울기가 상수 $\pm \lambda$이므로 덜 중요한 가중치를 정확히 $0$으로 밀어 Sparse 모델을 유도한다.
2. **L2 Regularization (Weight Decay)**: 손실에 $\frac{\lambda}{2} \sum w_i^2$를 더한다. 갱신 시 매 스텝 가중치를 $(1 - \eta \lambda)$ 비율로 감쇠시켜 큰 가중치를 억제하고 부드러운 결정 경계를 만든다.
3. **Dropout**: 학습 시 각 은닉 뉴런을 확률 $p$로 비활성화해 특정 뉴런 조합에 과도하게 의존(Co-adaptation)하는 현상을 줄인다. 추론(`model.eval()`) 때는 모든 뉴런을 켜되, 학습 중 살아남은 뉴런 출력을 $\frac{1}{1-p}$로 미리 키워 두는 **Inverted Dropout**으로 학습과 추론의 기댓값 스케일을 맞춘다.
4. **Early Stopping**: 검증 손실을 추적해 더 이상 개선되지 않으면 학습을 멈추고, 최저 검증 손실 시점의 체크포인트를 복원한다. 실제 MNIST에 적용해 본 로그와 구현 세부사항은 [미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping](../07-labs-and-case-studies/maze-search-and-early-stopping.md)에 적어두었다.

---

### 관련 문서
- 이전: [고전 머신러닝 알고리즘과 학습 패러다임](../01-foundations/classical-ml-paradigms.md)
- 실습: [미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping (ASN2, ASN3)](../07-labs-and-case-studies/maze-search-and-early-stopping.md)
- 다음: [Gradient Vanishing, 학습 안정화, Data Augmentation](./training-stability-and-data.md)

[← 이전: 고전 머신러닝](../01-foundations/classical-ml-paradigms.md) · [US6A 목차](../README.md) · [다음: 학습 안정화와 증강 →](./training-stability-and-data.md)
