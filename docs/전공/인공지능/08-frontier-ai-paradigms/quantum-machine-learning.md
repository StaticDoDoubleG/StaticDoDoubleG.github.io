---
title: Quantum Machine Learning: NISQ, VQC, Barren Plateaus, QNG
description: 양자 중첩·얽힘과 측정 기초, NISQ 시대 하드웨어 제약(Gate Error, Decoherence, T2 Coherence Time, Nighthawk r2/r3), Variational Quantum Circuits(Feature Map·Ansatz·하이브리드 루프), Barren Plateaus 원인, Quantum Natural Gradient(QFIM) 정리
course: US6A
theme: 08-frontier-ai-paradigms
order: 23
tags: [Quantum-ML, NISQ, Qubit, VQC, PQC, Barren-Plateaus, QNG, QFIM]
---

# Quantum Machine Learning: NISQ, VQC, Barren Plateaus, QNG

실리콘 기반 고전 하드웨어는 공정 미세화와 발열 면에서 점차 물리적 한계에 가까워지고 있다. **Quantum Machine Learning (QML)**은 양자역학의 중첩(Superposition)과 얽힘(Entanglement)을 계산 자원으로 삼아 고차원 상태 공간을 다루려는 분야다. 다만 현재 양자 하드웨어에는 뚜렷한 물리적 제약이 걸려 있어 이론적 양자 알고리즘을 그대로 돌리기 어렵고, 이 제약 위에서 **Variational Quantum Circuits (VQC)**, **Barren Plateaus**, 그리고 **Quantum Natural Gradient (QNG)**로 이어지는 고유한 최적화 문제가 전개된다. 강의 내용을 바탕으로 이 흐름을 정리해보았다.

![Quantum Machine Learning 하이브리드 VQC 루프, Barren Plateaus, QNG 개요](../assets/quantum-ml-vqc-qng.svg)

---

## 1. 양자 상태 표현과 측정 원리

고전 비트가 $0$ 또는 $1$ 중 하나의 상태만 갖는 반면, 양자 계산 단위인 **Qubit**은 세 가지 원리로 상태를 표현하고 결과를 얻는다.

- **Superposition (중첩)**: 단일 큐비트 상태 $|\psi\rangle$는 $|0\rangle$과 $|1\rangle$의 복소 선형 결합으로 표현된다.
  $$
  |\psi\rangle = \alpha |0\rangle + \beta |1\rangle, \qquad |\alpha|^2 + |\beta|^2 = 1
  $$
  측정 시 $|0\rangle$이 관측될 확률은 $|\alpha|^2$, $|1\rangle$이 관측될 확률은 $|\beta|^2$다. $n$개의 큐비트가 중첩되면 $2^n$차원 복소 힐베르트 공간(Hilbert Space)의 상태 벡터를 표현할 수 있어, 큐비트 수가 늘수록 상태 공간이 지수적으로 커진다.
- **Entanglement (얽힘)**: 둘 이상의 큐비트가 개별 상태의 곱으로 분리되지 않고 결합된 상태다. 대표적인 2큐비트 얽힘 상태(Bell State)는 다음과 같다.
  $$
  |\Phi^+\rangle = \frac{1}{\sqrt{2}}\big(|00\rangle + |11\rangle\big)
  $$
  얽힌 두 큐비트는 거리와 무관하게 상관관계를 유지해 한쪽을 측정하면 다른 쪽 상태도 즉시 결정된다. QML에서는 이 얽힘을 이용해 고전 선형 변환으로 표현하기 어려운 고차 변수 간 상관관계를 모델링한다.
- **Quantum Inference (측정과 통계 추정)**: 회로 연산을 마친 양자 상태 $|\psi\rangle$ 자체를 직접 들여다볼 수는 없다. 회로를 여러 번 반복 실행(Shots)해 고전 비트열을 측정(Measurement)하고, 표본 분포로부터 기댓값과 손실 함수 값을 통계적으로 추정한다.

---

## 2. NISQ 시대의 하드웨어 제약

$2^n$ 차원의 상태 공간이라는 이론적 가능성은 현재 양자 하드웨어가 놓인 **NISQ (Noisy Intermediate-Scale Quantum)** 단계의 물리적 제약에 곧바로 부딪힌다.

1. **Noisy (Gate Errors & Decoherence)**: 큐비트는 열이나 전자기파 같은 외부 간섭에 극도로 민감하다. 환경과 상호작용해 양자 정보를 잃는 **Decoherence**가 발생하고, 양자 게이트를 거칠 때마다 **Gate Error**가 쌓인다.
2. **Intermediate-Scale (50 ~ 1,000+ Qubits)**: 현재 프로세서는 고전 슈퍼컴퓨터로 직접 시뮬레이션하기에는 크지만, Shor Code나 Surface Code 같은 완전한 **Quantum Error Correction (QEC)**을 올려 오류 없는 논리 큐비트를 대량으로 만들기에는 아직 규모가 부족하다.
3. **Coherence Time ($T_2$)과 Shallow Circuits**: **Coherence Time ($T_2$)**은 양자 정보가 유지되는 유효 수명이다. QEC가 없으므로 모든 게이트 연산은 $T_2$가 지나기 전에 끝나야 하며, 회로 깊이(Depth)가 깊어지면 누적 오류가 신호를 덮어 순수 잡음만 남는다(결국 회로가 깊을수록 좋은 딥러닝 직관이 여기서는 정반대로 작동한다). 따라서 NISQ 하드웨어에서는 반드시 **Shallow Circuit(얕은 회로)**만 실행할 수 있다.

하드웨어 세대 자체는 꾸준히 확장되고 있다. **Nighthawk r2 (2026)**는 향상된 회로 실행 속도를 갖춘 **120개** 프로그래밍 가능 큐비트를 제공하며, 2027년 발표 예정인 **Nighthawk r3**는 **520개** 프로그래밍 가능 큐비트와 **10,000회** 양자 연산을 목표로 설계되었다. 그럼에도 물리 큐비트 개수만 늘리는 것이 아니라 낮은 오류율과 안정적인 큐비트 간 연결성(Connectivity)을 함께 유지하는 **Scaling Challenge**가 여전히 남아 있다.

---

## 3. 얕은 회로 위의 학습 구조: Variational Quantum Circuits (VQC)

NISQ의 Shallow Circuit 제약 안에서 머신러닝을 수행하기 위해 고안된 하이브리드 양자-고전 모델이 **VQC (Variational Quantum Circuit)** 또는 **PQC (Parameterized Quantum Circuit)**다. 딥러닝의 신경망 계층에 대응하는 역할을 하며, 양자 프로세서(QPU)와 고전 컴퓨터가 일을 나눠 맡는다.

- **Feature Map**: 고전 입력 데이터 $x$를 양자 게이트 변환 $U_{\text{feat}}(x)$로 양자 상태 $|\psi(x)\rangle$에 인코딩한다.
- **Ansatz ($U(\theta)$)**: 학습 가능한 파라미터 $\theta$를 가진 회전 게이트(Rotation Gates)와 얽힘 게이트(Entanglers) 블록을 $T_2$ 제약 안에서 $d$회 반복한다.
- **Measurement & Classical Optimization**: 출력 큐비트를 측정해 비용 함수 $\mathcal{L}(\theta)$를 평가하고, 고전 옵티마이저가 파라미터 $\theta$를 갱신해 다시 양자 회로에 전달한다.

```text
[Quantum Processor]                                        [Classical Computer]
|0⟩^⊗n ─▶ Feature Map U(x) ─▶ Ansatz V(θ) × d ─▶ Measure ─▶ Cost L(θ) 평가
                                   ▲                              │
                                   └──── Update Parameters θ ◀────┘ Optimizer
```

전체 학습 루프의 개념을 의사코드로 적어보면 다음과 같다.

```python
# 하이브리드 VQC 학습 루프 예제
theta = init_parameters(num_layers=d, num_qubits=n)

for step in range(num_steps):
    # 1. 양자 회로 실행 및 측정으로 비용 L(theta)와 기울기 추정 (예: parameter-shift rule)
    loss = evaluate_vqc_cost(theta, x_batch, y_batch, shots=1024)
    grad = estimate_quantum_gradient(theta, x_batch, y_batch)

    # 2. 고전 옵티마이저로 파라미터 갱신 (일반 GD 또는 QNG)
    theta = optimizer.step(theta, grad)
```

이 하이브리드 구조 덕분에 얕은 회로만으로도 얽힘을 활용한 미분 가능 계층을 구성할 수 있지만, 큐비트 수 $n$을 늘려 문제를 키우는 순간 고전 옵티마이저가 전혀 진행하지 못하는 또 다른 병목이 나타난다.

---

## 4. VQC 규모 확장의 장벽: Barren Plateaus

큐비트 수 $n$이 증가하면 파라미터 $\theta_i$에 대한 손실 기울기의 분산이 지수적으로 $0$에 수렴하는 **Barren Plateaus** 현상이 발생한다.

$$
\mathbb{E}\!\left[\frac{\partial \mathcal{L}}{\partial \theta_i}\right] = 0, \qquad
\operatorname{Var}\!\left[\frac{\partial \mathcal{L}}{\partial \theta_i}\right] \in \mathcal{O}\!\left(2^{-n}\right)
$$

파라미터 공간 대부분이 기울기가 사실상 $0$인 평탄 지대로 변해 버린다. 특히 NISQ 하드웨어에서는 유한한 측정 횟수에서 오는 **Shot Noise**가 항상 섞여 있으므로, 기울기가 $2^{-n}$ 수준으로 작아지면 측정해 봐도 그게 진짜 경사인지 그냥 샘플링 잡음인지 구분할 도리가 없어진다.

Barren Plateaus가 발생하는 근본 원인은 두 가지다.

1. **High Expressivity**: 무작위로 초기화되었거나 지나치게 깊게 얽힌(Deeply Entangled) Ansatz는 힐베르트 공간 전체를 고르게 덮는 무작위 유니타리 변환에 가까워진다. 그 결과 개별 파라미터 변화가 출력에 미치는 국소 기울기 신호가 평균화되어 $0$에 가깝게 상쇄된다.
2. **Global Measurements**: $n$개 큐비트 전체 상태를 한꺼번에 비교하는 **Global Cost Function**을 쓰면 회로가 얕아도 $n$이 커질수록 무작위 상태 간 내적이 지수적으로 $0$에 가까워져 국소 학습 신호가 사라진다. 반면 소수 큐비트만 측정하는 **Local Cost Function**을 쓰면 이 현상이 크게 완화된다.

딥러닝의 [Gradient Vanishing](../02-deep-learning/training-stability-and-data.md)과 비교해보면 차이가 더 선명하다.

| 비교 항목 | 딥러닝의 Gradient Vanishing | QML의 Barren Plateaus |
|---|---|---|
| **주요 증가 축** | 네트워크 깊이 $L$ (층 수) | 큐비트 수 $n$ (상태 공간 차원 $2^n$) |
| **발생 원인** | 역전파 연쇄곱에서 $1$ 미만 도함수의 반복 곱 | 과도한 회로 표현력·얽힘 + Global Measurement |
| **노이즈 영향** | 부동소수점 정밀도 한계 | 유한 측정(Shot Noise)에 기울기 신호가 매몰 |
| **완화 방향** | ReLU, He 초기화, Residual, BatchNorm | 얕은 구조화 Ansatz, Local Cost Function, QNG |

---

## 5. 정보 기하학 기반 최적화: Quantum Natural Gradient (QNG)

일반 경사하강법($\theta_{t+1} = \theta_t - \eta \nabla \mathcal{L}$)은 파라미터 공간 $\theta$를 평탄한 유클리드 공간으로 취급해 모든 방향에 같은 보폭을 적용한다. 그러나 양자 회로에서는 파라미터를 같은 크기 $\Delta \theta$만큼 움직이더라도, 현재 위치와 게이트 구조에 따라 실제 양자 상태 $|\psi(\theta)\rangle$가 힐베르트 공간에서 이동하는 거리가 크게 달라진다.

**Quantum Natural Gradient (QNG)**는 손실 값의 유클리드 기울기만 쓰지 않고 양자 상태 공간의 **Information Geometry(정보 기하학)**를 반영해 파라미터를 갱신한다.

- **Quantum Fisher Information Matrix (QFIM, $F$)**: 양자 상태 공간의 **Metric Tensor** 역할을 한다. 파라미터 변화 $\Delta \theta$가 실제 양자 상태 간 거리를 얼마나 바꾸는지 행렬 $F$로 인코딩한다.
- **QNG 갱신 식**:

$$
\theta_{t+1} = \theta_t - \eta F^{-1} \nabla \mathcal{L}(\theta_t)
$$

일반 경사하강법에는 평탄하게만 보이는 영역에서도 $F^{-1}$이 양자 상태 공간의 곡률을 보정해 실제 상태가 최저점을 향해 가장 빠르게 변하는 방향을 찾아준다. 동일한 VQC 에너지 최소화 문제에서 일반 경사하강법이 60~100스텝 이상 거쳐 느리게 수렴하는 구간을 QNG는 약 20스텝 내외로 단축한다. 다만 매 스텝 행렬 $F$를 추정하고 역행렬 $F^{-1}$을 계산하는 추가 비용이 발생하므로, 실제 회로에서는 블록 대각 근사(Block-Diagonal QFIM) 등으로 계산량을 줄여 적용한다.

---

### 관련 문서
- 고전 딥러닝의 기울기 소실과 최적화: [Gradient Vanishing, 학습 안정화, Data Augmentation](../02-deep-learning/training-stability-and-data.md)
- 고전 AI 하드웨어 비교(GPU·TPU·LPU): [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)
- 이전 글: [규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators](./neuro-symbolic-and-pinn.md)

[← 이전: Neuro-Symbolic AI와 PINN](./neuro-symbolic-and-pinn.md) · [US6A 목차](../README.md) · [전체 목록](../../README.md)
