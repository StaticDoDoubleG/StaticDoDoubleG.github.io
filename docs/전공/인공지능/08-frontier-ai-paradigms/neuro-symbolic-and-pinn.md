---
title: 규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators
description: System 1 신경망과 System 2 기호 추론의 대비, Neuro-Symbolic AI 3대 아키텍처(Modular Integration, Differentiable Logic/LTN, Symbolic Embedding/GNN)와 AlphaGeometry, PINN의 Automatic Differentiation 기반 PDE 손실·Forward/Inverse 문제·PyTorch 구현, Neural Operators 비교
course: US6A
theme: 08-frontier-ai-paradigms
order: 22
tags: [Neuro-Symbolic-AI, System-1-2, Logic-Tensor-Networks, AlphaGeometry, PINN, PDE, Neural-Operators, PyTorch]
---

# 규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators

순수 데이터 기반 딥러닝은 관측된 표본에서 통계적 상관관계를 학습하는 데 최적화되어 있다. 이미지 인식이나 자연어 생성처럼 규칙을 손으로 적기 어려운 영역에서는 잘 작동하지만, 학습 분포를 조금만 벗어나면 논리적 모순을 만들거나 물리 법칙에 어긋나는 예측을 내놓곤 한다. 이미 알고 있는 구조적 사전 지식을 신경망에 결합하려는 시도는 크게 두 갈래로 발전해 왔다. 형식 논리와 규칙을 결합하는 **Neuro-Symbolic AI**, 그리고 편미분방정식(PDE) 형태의 물리 법칙을 결합하는 **PINN (Physics-Informed Neural Network)**과 **Neural Operators**다. 두 영역의 공통 원리와 구조를 한 흐름으로 정리해보았다.

![Neuro-Symbolic AI와 Physics-Informed AI 구조 개요](../assets/neuro-symbolic-and-pinn.svg)

---

## 1. System 1과 System 2: 순수 신경망과 기호 추론의 대비

LLM을 포함한 순수 신경망은 주어진 문맥에서 확률적으로 그럴듯한 다음 토큰을 추정하는 **System 1 (직관적 패턴 매칭)**에 가깝다. 처리 속도가 빠르고 잡음이 섞인 비정형 입력을 잘 다루지만, 문제 밑바탕의 규칙 자체를 엄밀하게 검증하지는 못해 Hallucination이나 추론 오류가 발생한다.

반대로 [탐색과 전문가 시스템](../01-foundations/search-and-planning.md)으로 대표되는 **Symbolic AI**는 명시적 규칙 위에서 연역 추론을 수행하는 **System 2 (논리적 검증)**에 해당한다. 논리 정합성과 해석 가능성([XAI](../06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md))이 확실하지만, 모호한 이미지나 자연어 입력을 직접 받아들이지 못한다.

| 비교 축 | System 1 (Neural Networks) | System 2 (Symbolic AI) | Neuro-Symbolic AI |
|---|---|---|---|
| **추론 성격** | 빠름, 자동적, 패턴 기반 | 느림, 단계적, 규칙·논리 기반 | 패턴 지각(Neural) + 규칙 검증(Symbolic) |
| **적합한 문제** | 얼굴 인식, 자연어 이해, 창의적 생성 | 복잡한 방정식 풀이, 코드 보안 검증, 형식 증명 | 데이터 학습과 엄밀한 규칙 준수가 모두 필요한 문제 |
| **한계** | Hallucination, 논리 오류, 외삽(Extrapolation) 실패 | 지식 획득 병목, 비정형 입력 처리 불가 | 신경망 표현과 기호 체계 간 인터페이스 설계 부담 |

Neuro-Symbolic AI는 이 두 체계를 어느 수준까지 밀착시켜 연결하느냐에 따라 세 가지 실용 아키텍처로 나뉜다.

---

## 2. Neuro-Symbolic AI의 세 가지 아키텍처

결합 방식은 신경망과 기호 엔진을 외부 인터페이스로 느슨하게 잇는 형태에서, 손실 함수나 임베딩 공간 안에 직접 녹여 넣는 형태로 점차 긴밀해진다.

### 2.1 Modular Integration (LLM + Formal Solver)
신경망은 지각과 번역만 맡고, 실제 논리 연산은 검증된 외부 솔버에 위임하는 구조다.

1. **Perception / Translation (Neural)**: LLM이나 비전 모델이 자연어·시각 입력을 First-Order Logic(FOL), Python 코드, Lean 증명 스크립트 같은 형식 언어(Formal Language)로 번역한다.
2. **Reasoning (Symbolic)**: SAT/SMT Solver, Prolog, Python 인터프리터, 정형 증명 검증기가 번역된 식을 결정론적으로 실행한다.

```text
예시: "가중치 그래프에서 최단 경로를 찾아 줘"
  → LLM(System 1)이 그래프와 요구사항을 Python A* 코드로 변환
  → Python 인터프리터(System 2)가 A* 알고리즘을 실행해 최적 경로 계산
```

기존 LLM 가중치를 재학습하지 않고도 솔버가 보장하는 정확성을 그대로 얻을 수 있으며, [Agentic AI의 도구 실행·Verifier 패턴](../05-multimodal-and-agents/agentic-ai-and-harness.md)과도 맥락이 닿아 있다. 다만 자연어를 형식 언어로 옮기는 **Autoformalization** 단계에서 의미를 잘못 번역하면 솔버가 잘못된 문제를 정확하게 풀어버리는 문제가 생긴다.

### 2.2 Differentiable Logic (Logic Tensor Networks, LTN)
외부 솔버를 호출하는 대신 논리 규칙 자체를 **신경망의 손실 함수에 직접 포함**하는 방식이다. 고전 논리의 `True / False`($\{1, 0\}$)는 불연속이어서 역전파로 미분할 수 없으므로, **Fuzzy Logic (T-Norms)**을 사용해 이산 논리값을 연속 구간 $[0, 1]$로 완화한다.

| 논리 연산 | Product Fuzzy Logic 표현 (미분 가능) |
|---|---|
| $\neg a$ (NOT) | $1 - a$ |
| $a \land b$ (AND, T-Norm) | $a \cdot b$ |
| $a \lor b$ (OR, T-Conorm) | $a + b - a \cdot b$ |
| $a \to b$ (Implication) | $1 - a + a \cdot b$ (Reichenbach) |

논리식 집합 $\mathcal{K}$의 만족도 $\operatorname{Sat}(\mathcal{K}) \in [0, 1]$을 손실 함수에 더하면, 신경망은 경사하강법으로 데이터 오차를 줄이면서 동시에 논리 규칙을 지키도록 학습된다.

$$
L_{\text{total}} = L_{\text{data}} + \lambda \left(1 - \operatorname{Sat}(\mathcal{K})\right)
$$

### 2.3 Symbolic Embedding (Knowledge-Infused Networks)
논리식을 손실 제약으로만 두지 않고, 규칙과 Knowledge Graph 자체를 연속 벡터 공간으로 임베딩해 신경망 내부 표현에 주입하는 방식이다.

```text
Logic Formulae (φ) ─▶ Parsing (Π) ─▶ AST ─▶ Embedding (E) ─▶ Sub-symbolic Embedding
                                                                      │
Uneducated Predictor (P) + Training Set ────────────────────▶ Training ─▶ Educated Predictor (P')
```

이산적인 기호 관계와 구문 트리(AST)를 **GNN (Graph Neural Network)** 등을 거쳐 벡터 공간에 투영한 뒤 예측기 학습에 결합한다. 추론 시 외부 솔버를 따로 부르지 않고 단일 순전파로 빠르게 결과를 낼 수 있다는 장점이 있다.

---

## 3. Modular Integration의 실증 사례: AlphaGeometry

Google DeepMind의 **AlphaGeometry**는 System 1과 System 2의 역할 분담이 고난도 추론에서 어떻게 작동하는지 잘 보여 주는 사례다. 국제수학올림피아드(IMO) 수준의 기하 문제는 주어진 조건만 기계적으로 연역해서는 풀리지 않고, 문제에 없는 보조선이나 보조점(**Auxiliary Construction**)을 먼저 떠올려야 증명이 열리는 경우가 많다.

```text
기하 문제 전제 (예: AB = AC, prove ∠ABC = ∠BCA)
        │
        ▼
┌───────────────────────────────────────────┐
│  Symbolic Deduction Engine (System 2)     │ ── Solved ──▶ 엄밀한 증명 출력
│  (규칙 기반 연역 추론 수행)                  │
└───────────────────────────────────────────┘
        │ Not solved                      ▲
        ▼                                 │ Add a construct (예: BC 중점 D 추가)
┌───────────────────────────────────────────┐
│  Language Model (System 1)                │
│  (Auxiliary Construction 후보 제안)        │
└───────────────────────────────────────────┘
```

Symbolic Deduction Engine이 현재 조건에서 유도 가능한 모든 기하 성질을 엄밀하게 전개하다가 막히면, Language Model이 직관적으로 보조점이나 보조선(예: 선분 $BC$의 중점 $D$)을 제안한다. 기호 엔진은 이 새 조건을 받아 다시 증명을 끝까지 검증한다. 이 반복 루프 덕분에 순수 LLM이 논리 비약으로 실패하던 올림피아드 기하 문제를 엄밀한 증명과 함께 풀어낼 수 있었다.

---

## 4. 물리 법칙의 손실 함수 통합: PINN

Differentiable Logic(LTN)이 논리 규칙을 손실 함수에 넣었다면, **PINN (Physics-Informed Neural Network)**은 자연 현상을 기술하는 **편미분방정식(PDE)**을 손실 함수에 직접 통합한다.

### 4.1 Automatic Differentiation 기반 PDE 잔차 손실
PINN은 시공 좌표 $(x, t)$를 입력받아 물리량 $u_\theta(x, t)$(온도, 유속, 압력 등)를 출력하는 신경망이다. 일반 신경망이 파라미터 $\theta$에 대해서만 역전파 미분을 수행하는 반면, PINN은 프레임워크의 **Automatic Differentiation**을 **입력 좌표 $(x, t)$에 대해서도 적용**해 편도함수 $\frac{\partial u_\theta}{\partial t}, \frac{\partial u_\theta}{\partial x}, \frac{\partial^2 u_\theta}{\partial x^2}$를 정확히 산출한다.

지배 방정식이 $\mathcal{N}[u] \equiv \frac{\partial u}{\partial t} + a\frac{\partial u}{\partial x} + b\frac{\partial^2 u}{\partial x^2} = 0$ (또는 유체역학의 Navier-Stokes 방정식)일 때 전체 손실은 세 항으로 구성된다.

$$
L_{\text{total}} = L_{\text{data}} + L_{\text{physics}} + L_{\text{boundary}}
$$

- **$L_{\text{data}}$**: 실제 측정값이 있는 좌표에서 예측 $u_\theta(x_i, t_i)$와 관측값 $u_i$의 오차를 줄인다.
- **$L_{\text{physics}}$ (Residual Loss)**: 도메인 내부의 임의 좌표(Collocation Points)에서 PDE 잔차 $\|\mathcal{N}[u_\theta(x, t)]\|^2$를 계산해 물리 법칙을 위반하는 예측에 패널티를 준다.
- **$L_{\text{boundary}}$ (BC / IC Loss)**: 초기 조건(Initial Condition)과 경계 조건(Boundary Condition)을 만족하도록 제약한다.

```text
Inputs (t, x) ─▶ Deep Neural Network ─▶ Output u_θ(x, t)
                                          ├──▶ BC / IC Loss ──────────────┐
                                          └──▶ Automatic Differentiation  │
                                               (∂u/∂t, ∂u/∂x, ∂²u/∂x²)    ├──▶ TOTAL LOSS
                                                      │                   │
                                                      ▼                   │
                                               Physics Residual Loss ─────┘
                                               (∂u/∂t + a∂u/∂x + b∂²u/∂x² = 0)
```

### 4.2 PyTorch 기반 `L_physics` 구현 예제
1차원 이류-확산(Advection-Diffusion) 방정식 $\frac{\partial u}{\partial t} + a\frac{\partial u}{\partial x} - \nu\frac{\partial^2 u}{\partial x^2} = 0$의 잔차 손실을 PyTorch로 적어보았다.

```python
import torch

def physics_residual_loss(model, x_col, t_col, a=1.0, nu=0.01):
    # 입력 좌표에 대해 계산 그래프를 유지해야 PDE 편도함수를 구할 수 있다
    x_col = x_col.clone().detach().requires_grad_(True)
    t_col = t_col.clone().detach().requires_grad_(True)

    u = model(torch.cat([x_col, t_col], dim=-1))
    ones = torch.ones_like(u)

    du_dt = torch.autograd.grad(u, t_col, grad_outputs=ones, create_graph=True)[0]
    du_dx = torch.autograd.grad(u, x_col, grad_outputs=ones, create_graph=True)[0]
    d2u_dx2 = torch.autograd.grad(du_dx, x_col, grad_outputs=torch.ones_like(du_dx), create_graph=True)[0]

    residual = du_dt + a * du_dx - nu * d2u_dx2
    return residual.square().mean()
```

여기서 `create_graph=True`를 빠뜨리면 2차 도함수 `d2u_dx2`를 구하거나 최종 `residual` 손실의 기울기를 신경망 파라미터 $\theta$까지 역전파할 수 없으므로 반드시 켜 두어야 한다.

---

## 5. Forward·Inverse 문제에서 Neural Operators로의 확장

$L_{\text{physics}}$가 도메인 전역에서 물리 제약을 걸어 주기 때문에, PINN은 두 유형의 문제에 모두 유용하다.

1. **Forward Simulation**: 대규모 시뮬레이션 학습 데이터셋 없이 초기·경계 조건과 지배 PDE만으로 물리 현상의 해 $u(x, t)$를 예측한다. 격자(Mesh)를 짜기 까다로운 형상에서도 좌표 샘플링만으로 학습이 가능하다.
2. **Inverse Discovery (System Identification)**: 관측 데이터가 드물고 흩어져(Sparse, Scattered) 있을 때, 알려지지 않은 물리 파라미터(예: 위 식의 점성 계수 $\nu$나 계수 $a$)를 학습 가능한 변수로 두고 신경망 가중치 $\theta$와 함께 최적화해 숨겨진 물성 상수를 역으로 추정한다.

다만 기본 PINN에는 현실적인 재학습 비용이 따른다. PINN 하나는 **고정된 초기 조건·경계 조건 하나에 대응하는 해 함수 $u(x, t)$**를 가중치에 암기하므로, 경계 조건이나 외부 환경이 조금만 바뀌어도 신경망을 처음부터 다시 최적화해야 한다.

**Neural Operators**는 이 제약을 넘기 위해 좌표에서 값으로 가는 함수 $(x, t) \mapsto u(x, t)$ 대신, **서로 다른 물리 조건(입력 필드)에서 결과 물리장(출력 필드)으로 가는 연산자(Operator) 매핑 $\mathcal{G}: a(\cdot) \mapsto u(\cdot)$** 자체를 학습한다. 한 번 학습된 Neural Operator는 새로운 시뮬레이션 조건이 주어져도 재학습 없이 단 한 번의 순전파로 결과를 뽑아낼 수 있어 유체역학, 기상 예보(Weather Forecasting), 대규모 과학 시뮬레이션 가속에 쓰인다.

사전 지식을 결합하는 네 가지 접근을 비교해보았다.

| 접근 방식 | 결합하는 사전 지식 | 결합 위치 | 추론 및 일반화 특성 |
|---|---|---|---|
| **Neuro-Symbolic (Modular)** | 형식 논리·알고리즘·증명 규칙 | 외부 솔버/검증기 호출 | 솔버 수준의 엄밀성 보장, Autoformalization 번역 정확도가 관건 |
| **Neuro-Symbolic (LTN / Embedding)** | 논리식, Knowledge Graph | 손실 함수(T-Norm) 또는 GNN 임베딩 | 미분 가능, 단일 순전파로 빠른 추론 |
| **PINN** | 지배 PDE + 초기/경계 조건 | Autograd 기반 잔차 손실($L_{\text{physics}}$) | 소량·희소 관측과 Inverse 문제에 적합, 조건 변경 시 재학습 필요 |
| **Neural Operator** | 물리장 간 함수 공간 매핑 | 연산자 아키텍처(함수 → 함수) | 조건이 바뀌어도 재학습 없이 고속 예측, 기상·유체 시뮬레이션에 적합 |

---

### 관련 문서
- 고전 기호 추론과 탐색: [상태 공간 탐색과 전문가 시스템](../01-foundations/search-and-planning.md)
- 자동 미분과 역전파 기초: [신경망의 계산, 역전파, 과적합](../02-deep-learning/neural-nets-and-backprop.md)
- 과학 도메인 멀티모달 모델: [World Models, VLA, AI4Science](../05-multimodal-and-agents/world-models-vla-and-science.md)
- 물리 동역학 제어 실습: [진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5)](../07-labs-and-case-studies/pendulum-world-model-control.md)
- 다음 글: [Quantum Machine Learning: NISQ, VQC, Barren Plateaus, QNG](./quantum-machine-learning.md)

[← 이전: 진자 World Model 제어 (ASN5)](../07-labs-and-case-studies/pendulum-world-model-control.md) · [US6A 목차](../README.md) · [다음: Quantum Machine Learning →](./quantum-machine-learning.md)
