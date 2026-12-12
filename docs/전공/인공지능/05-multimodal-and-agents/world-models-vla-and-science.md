---
title: World Models, VLA, AI4Science
description: 내부 시뮬레이터 World Model의 3요소, 픽셀 예측 병목과 JEPA(V-JEPA 2) vs 생성형(Genie 4), VLA(RT-2)와 Action/State Token·물리적 정밀도와 데이터 병목, AI4Science(AlphaFold, RoseTTAFold, RFdiffusion, AlphaGenome 2)
course: US6A
theme: 05-multimodal-and-agents
order: 14
tags: [World-Model, JEPA, Genie, VLA, RT-2, AI4Science, AlphaFold, RFdiffusion, AlphaGenome]
---

# World Models, VLA, AI4Science

[앞선 글](./multimodal-alignment-and-vlm.md)에서 다룬 VLM이 세상을 보고 듣는 단계라면, 그다음은 환경이 어떻게 변할지 예측하고 직접 개입하는 단계다. 물리적 변화를 내부에서 모사하는 **World Model**, 멀티모달 문맥을 로봇 제어 명령으로 바꾸는 **VLA**, 그리고 단백질·유전체 같은 과학 도메인으로 같은 원리를 확장한 **AI4Science**를 한 흐름으로 정리해보았다. World Model을 실제로 구현하고 제어에 써 본 실험 기록은 [진자 World Model 설계 (ASN5)](../07-labs-and-case-studies/pendulum-world-model-control.md)에 따로 적어두었다.

---

## 1. World Model: 환경의 내부 시뮬레이터

**World Model**은 현재 관측과 에이전트의 행동을 입력받아 환경의 다음 상태를 예측하는 내부 시뮬레이터다. 단순히 다음 비디오 프레임을 그럴듯하게 이어 붙이는 것이 아니라, 대상 세계의 **물리 법칙과 인과관계(Causality)**를 모델 안에 내재화하는 것이 목적이다.

### 1.1 세 가지 구성 요소
- **Perception**: 원시 감각 입력(영상, 센서, 메모리)을 예측과 계획에 쓰기 좋은 상태 표현으로 인코딩한다.
- **Prediction**: 시간 경과와 행동에 따라 환경 상태가 어떻게 바뀔지 동역학을 모델링한다.
- **Imagination (Rollout)**: 실제 환경에서 위험하거나 비용이 큰 행동을 바로 실행하기 전에, 내부 모델에서 여러 후보 시나리오의 미래를 미리 굴려 본다.

```text
현재 관측 + 이전 상태 → Perception → 잠재 상태 표현
                                        ↓
                        Prediction / Imagination (후보 행동 시뮬레이션)
                                        ↓
                            다음 상태 예측 → 행동 선택 및 계획
```

### 1.2 픽셀 공간 예측의 한계
초기 세계 모델들은 다음 프레임의 모든 픽셀 값을 그대로 재구성하는 방식으로 미래를 예측하려 했다. 하지만 막상 해보면 두 가지 병목이 곧바로 드러난다.
1. **Pixel-Level Reconstruction Bottleneck**: 고해상도 영상의 모든 픽셀을 매 스텝 복원하려면 연산량이 지나치게 크다.
2. **현실 세계의 무작위성 (Inherent Stochasticity)**: 바람에 흔들리는 나뭇잎, 불규칙한 물결, 카메라 센서 노이즈는 본질적으로 예측할 수 없고 물리적 인과관계와도 무관하다. 픽셀 단위 MSE를 줄이려 들면 모델이 중요한 물체 운동 대신 이런 잡음을 맞히는 데 용량을 낭비하게 된다.

### 1.3 JEPA와 세계 모델의 두 갈래: V-JEPA 2 vs Genie 4
픽셀 복원 병목을 피하기 위해 나온 예측형 구조가 **JEPA (Joint Embedding Predictive Architecture)**다. JEPA는 픽셀 디코더를 아예 없애고 **Latent Space 안에서만 미래의 추상 표현을 예측**한다. 마스킹된 비디오 프레임을 인코더와 Predictor로 통과시켜 예측한 미래 표현을, 마스킹되지 않은 프레임을 EMA(Exponential Moving Average) 인코더에 통과시킨 타깃 표현과 L1 손실(`stop-grad` 적용)로 맞춘다.

이로 인해 최근의 World Model은 목적에 따라 크게 두 갈래로 나뉘었다.

| 비교 항목 | 예측형 World Model (예: V-JEPA 2) | 생성형 World Model (예: Genie 4) |
|---|---|---|
| **예측 대상** | 추상화된 **Latent Representation**의 미래 | 사람이 볼 수 있는 **대화형 픽셀 세계** |
| **주된 목적** | 물리 이해, 동역학 예측, 로봇·에이전트 Planning | 사용자 행동에 반응하는 시각·물리·오디오 실시간 시뮬레이션 |
| **픽셀 재구성** | 의도적으로 생략 (무의미한 잡음 제거·연산 절감) | 직접 생성 (가상 환경·시각 피드백 제공) |
| **차이점** | 무슨 일이 일어날지 동역학만 잠재 공간에서 예측 | 그 일이 벌어지는 세계를 픽셀 수준으로 시각화 |

---

## 2. VLA (Vision-Language-Action): 행동을 모달리티로 다루기

VLM이 장면을 텍스트로 설명(Describing)하는 모델이라면, **VLA**는 시각과 언어 지시를 받아 물리 세계와 직접 상호작용(Interacting)하는 저수준 제어 명령(관절 토크, 모터 위치, 엔드 이펙터 이동량 $\Delta T$ 및 회전량 $\Delta R$)을 출력한다.

### 2.1 Action Tokens, RT-2, State-to-Token Quantization
- **Action Tokens**: 연속적인 로봇 제어 값을 이산 구간으로 양자화해 정수 토큰 시퀀스(예: `132 114 128 5 25 156`)로 표현한다. Transformer가 텍스트 토큰을 생성하듯 행동 토큰을 자동회귀 예측한 뒤, 출력 토큰을 다시 연속 제어값($\Delta T, \Delta R$)으로 De-tokenize하는 방식이다.
- **RT-2**: 웹 규모 시각-언어 지식을 사전학습한 VLM을 Robot Demonstration 데이터와 공동 학습시켜, 학습 때 직접 지시받지 않은 추상적 명령(예: `"멸종된 동물을 집어라"` → 공룡 장난감 선택)까지 일반화할 수 있음을 보였다.
- **State-to-Token Quantization**: 행동뿐 아니라 관절 위치·속도·물체 좌표 같은 연속 물리 상태도 VQ-VAE 계열 양자화기로 이산 **State Token**으로 압축해 시퀀스 정책 모델이 처리하게 한다.

### 2.2 VLA가 부딪히는 두 가지 병목
1. **의미적 그럴듯함 vs 물리적 정밀도 (Zero Tolerance)**  
   텍스트나 이미지 생성에서는 단어가 조금 달라지거나 픽셀이 몇 칸 어긋나도 큰 문제가 안 된다. 반면 로봇 제어에서는 목표 좌표가 밀리미터 단위로만 틀려도 물체를 놓치거나 장비와 충돌한다.
2. **데이터 희소성 (Data Scarcity Bottleneck)**  
   웹에는 수십억 쌍의 텍스트-이미지 데이터가 널려 있지만, 실제 로봇이 물체를 조작하며 기록한 Action Data는 장비 비용, 실행 시간, 안전 제약 때문에 턱없이 부족하다.

### 2.3 VLA와 World Model의 결합
World Model은 바로 이 데이터 부족과 안전성 문제를 보완하는 역할을 맡는다.
- **Synthetic Trajectory Generation (Learning in Imagination)**: 세계 모델 내부에서 물리적으로 일관된 가상 궤적을 대량 생성해 로봇 정책 학습 데이터를 불린다(물론 가상과 현실의 괴리를 줄이는 Sim-to-Real 문제가 뒤따른다).
- **Physical Grounding & Action Evaluation**: 후보 행동 A, B, C를 실제 하드웨어에서 곧장 시도하기 전에 World Model로 미래 결과를 미리 시뮬레이션해 보고, 충돌 없이 성공 가능성이 높은 행동을 선택한다.

이러한 로보틱스 데이터 확장 전략($\pi_0$, LAPA, V-JEPA 2-AC, Isaac Sim, Cosmos 등)과 Sim-to-Real 문제는 [Physical AI 포스트](./physical-ai-and-sim-to-real.md)에서 더 자세히 정리해보았다.

---

## 3. AI4Science: 멀티모달 언어로서의 생물학

멀티모달 Transformer와 Diffusion의 구조는 자연어와 영상에만 머무르지 않고 분자생물학과 유전체학에서도 광범위하게 쓰이고 있다. 생물학 데이터 자체가 여러 모달리티가 얽힌 시스템이기 때문이다.
- **1D 시퀀스**: 아미노산 서열, DNA/RNA 염기 서열
- **3D 구조**: 원자의 3차원 좌표와 기하학적 접힘(Folding), 복합체 구조
- **물리·정량 성질**: 에너지 상태, 화학적 결합 친화도, 전하 분포, 유전자 발현량, 현미경 이미지, 분자 그래프

### 3.1 Predictor vs Generator: 단백질 구조 예측에서 De Novo 설계로
2024년 노벨 화학상은 계산 단백질 구조 예측(**AlphaFold** — Demis Hassabis, John Jumper)과 계산 단백질 설계(**RoseTTAFold / RFdiffusion** — David Baker)에 수여되었다. 두 접근은 각각 Predictor와 Generator로 깔끔하게 대비된다.

| 구분 | Structure Prediction (AlphaFold / RoseTTAFold) | De Novo Protein Design (RFdiffusion) |
|---|---|---|
| **역할** | Predictor (기존 생명 시스템의 구조 이해) | Generator (자연계에 없는 새 단백질 설계) |
| **입력** | 알려진 1D 아미노산 서열 (+ 다중서열정렬 MSA) | 기능적 제약(표적 결합 부위, 대칭성 등) |
| **출력** | 예측된 3D 원자 좌표 및 신뢰도 | 완전히 새로운 3D 단백질 구조와 대응 서열 |
| **동작 원리** | 서열-잔기·잔기-잔기 쌍 표현을 반복 정제해 3D 구조 모듈로 좌표 산출 | [Diffusion](../04-generative-ai/diffusion-and-control.md) 역과정을 3D 구조에 적용해 무작위 3D 노이즈에서 RoseTTAFold의 구조 지식을 가이드로 반복 Denoising |

### 3.2 유전체 멀티모달 모델: AlphaGenome 2
단백질 수준을 넘어 DNA 서열에서 세포 기능을 직접 예측하는 대표 사례가 **AlphaGenome 2**다.
- **입력**: 최대 1Mb 길이의 긴 DNA 염기 서열을 분할 인코딩해 상호 연결된 Transformer로 처리한다.
- **출력**: RNA-seq, CAGE, PRO-cap, DNase, ATAC, 히스톤 변형, 전사인자(TF) 결합, 스플라이싱 위치, 3D 염색체 접촉 지도(Contact Maps) 등 수천 종의 생물학적 지표를 최대 단일 염기(1 bp) 해상도까지 동시 예측한다.
- **세포 유형 특이적 예측**: 동일한 유전자 변이(Variant)가 적혈구·B세포 등 서로 다른 세포 유형과 상태에서 유전자 발현을 어떻게 다르게 바꾸는지 모델링해, 질병 메커니즘 규명과 기능적 변이 식별에 활용된다.

---

### 관련 문서
- 이전: [멀티모달 정렬과 VLM: CLIP, ImageBind, LLaVA, Chameleon, Omni](./multimodal-alignment-and-vlm.md)
- 다음: [Agentic AI: 아키텍처, 프로토콜(MCP·A2A), Harness Engineering, 자기 개선](./agentic-ai-and-harness.md)
- 로보틱스 데이터 확장 심화: [Physical AI: Action Data 병목, VLA, 비라벨 비디오·합성 데이터, Sim-to-Real](./physical-ai-and-sim-to-real.md)
- 실습: [진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5)](../07-labs-and-case-studies/pendulum-world-model-control.md)
- RFdiffusion의 생성 원리: [Diffusion 모델과 조건 제어](../04-generative-ai/diffusion-and-control.md)

[← 이전: 멀티모달 정렬과 VLM](./multimodal-alignment-and-vlm.md) · [US6A 목차](../README.md) · [다음: Agentic AI와 Harness Engineering →](./agentic-ai-and-harness.md)
