---
title: Physical AI: Action Data 병목, VLA, 비라벨 비디오·합성 데이터, Sim-to-Real
description: 로보틱스의 Action Data Bottleneck과 Embodiment Gap, Web-to-Real(RT-2)과 Cross-Embodiment(π₀→π₀.₇), 비라벨 비디오 기반 LAPA와 V-JEPA 2-AC, 합성 데이터(Isaac Sim/Lab·GR00T, Cosmos·GR00T-Dreams), Sim-to-Real Gap과 Gemini Robotics 2.5 정리
course: US6A
theme: 05-multimodal-and-agents
order: 16
tags: [Physical-AI, Robotics, VLA, RT-2, Pi0, GR00T, LAPA, V-JEPA, Isaac-Sim, Cosmos, Sim-to-Real]
---

# Physical AI: Action Data 병목, VLA, 비라벨 비디오·합성 데이터, Sim-to-Real

[Agentic AI](./agentic-ai-and-harness.md)가 API나 터미널 같은 디지털 환경에서 동작한다면, **Physical AI**는 카메라·센서 입력과 자연어 지시를 바탕으로 실제 물리 공간의 로봇 팔이나 휴머노이드를 제어한다. [World Models, VLA, AI4Science](./world-models-vla-and-science.md)에서 VLA와 World Model의 기본 구조를 살펴보았는데, 이를 실제 로보틱스 규모로 확장하려 하면 모델 아키텍처보다 먼저 **Action Data 부족**이라는 물리적 병목에 부딪힌다.

최근 Physical AI 연구들은 대체로 이 데이터 병목을 어떻게 해결할 것인가에 따라 세 갈래로 나뉜다. 병목의 원인부터 시작해 기존 지식·다중 로봇 데이터 재사용, Unlabeled Video 활용, Synthetic Trajectory 생성, 그리고 실제 하드웨어 배포 시 마주치는 Sim-to-Real Gap까지 순서대로 정리해보았다.

![Physical AI 데이터 병목 및 3대 확장 전략](../assets/physical-ai-data-strategies.svg)

---

## 1. Action Data Bottleneck과 Embodiment Gap

LLM과 VLM이 빠르게 스케일링될 수 있었던 이유는 웹에 이미 수조 개의 텍스트 토큰과 수십억 장의 이미지-텍스트 쌍이 쌓여 있었기 때문이다. 반면 로보틱스에서는 학습 데이터를 모으는 일 자체가 물리적 제약에 묶여 있다.

- **Expensive Data Collection**: 실제 Robot Action Data를 수집하려면 물리 하드웨어와 원격조작자(Teleoperator)가 실시간으로 작업을 직접 시연해야 한다.
- **Limited Scalability**: 다양한 물체와 환경에 걸친 궤적을 사람 손으로 일일이 녹화하는 방식은 시간과 비용이 그대로 비례해 늘어나므로, 인터넷 규모로 확장하기가 어렵다.
- **Embodiment-Specific Actions**: 로봇마다 관절 자유도(DoF), 링크 길이, 그리퍼 형태, 제어 주기가 다르다. 한 로봇에서 기록한 모터 제어 명령을 다른 하드웨어에 그대로 옮겨 쓸 수 없다.

그렇다면 이미 방대하게 존재하는 유튜브나 일상 속 **Human Video**를 학습에 그대로 쓰면 되지 않냐는 생각이 들 수 있다. 하지만 일반 영상은 로봇 정책 학습에 곧장 투입하기 어려운 두 가지 간극을 안고 있다.

1. **Missing Action Labels**: 일반 영상에는 픽셀 프레임의 연속만 담겨 있을 뿐, 로봇의 관절 변위나 모터 토크 같은 저수준 **Action Label**이 없다(요리 영상에 `"오른팔 3번 관절 토크 +0.4Nm"` 같은 자막이 붙어 있지는 않으니까).
2. **Embodiment Gap**: 인간의 다섯 손가락·팔 관절 구조와 2지 그리퍼·휴머노이드의 기구학적 구조 자체가 다르다. 영상 속 사람의 움직임은 로봇이 실제로 실행할 수 있는 제어 공간으로 다시 번역되어야 한다.

---

## 2. 기존 지식과 다중 로봇 데이터 재사용: RT-2와 $\pi_0 \to \pi_{0.7}$

실제 로봇 시연 데이터가 적을 때 가장 먼저 취할 수 있는 방향은 이미 확보된 **웹 규모 시각-언어 지식**과 **여러 로봇에서 모은 시연 데이터**를 최대한 재사용하는 것이다.

### 2.1 Web-to-Real: RT-2
Google DeepMind의 **RT-2**는 인터넷 규모의 이미지-텍스트로 사전학습된 VLM 백본을 가져와, 여기에 Robot Demonstration 데이터를 함께 학습시키는 **VLA (Vision-Language-Action)** 구조를 제시했다. 웹 사전학습 단계에서 이미 다양한 객체와 개념을 익혀 두었기 때문에, 로봇 시연 데이터에 직접 등장하지 않은 물체나 추상적인 지시에도 **Semantic Generalization**이 작동한다.

### 2.2 Cross-Embodiment Learning: $\pi_0 \to \pi_{0.7}$
RT-2로 의미 이해 쪽은 확장되었지만, 단일 로봇 플랫폼 하나에서 수집한 시연 데이터 양은 여전히 작다. 여기에 초기 VLA처럼 연속 모터 명령을 이산 토큰(Discrete Action Token)으로 양자화하면 빨래 개기처럼 고주파·고자유도 움직임이 필요한 작업에서 정밀도가 떨어진다.

Physical Intelligence의 **$\pi_0$**는 단팔, 양팔 매니퓰레이터, 이동형 플랫폼 등 서로 다른 로봇에서 모은 Action Data를 하나의 공유 VLA 모델로 통합 학습하는 **Cross-Embodiment Training**과, 연속 제어 분포를 직접 생성하는 **Continuous Action Generation**으로 이 제약을 보완했다. 덕분에 특정 로봇에서 익힌 조작 스킬이 다른 하드웨어 플랫폼과 환경으로 전이되며, 후속 **$\pi_{0.7}$**에서는 모델 규모가 커지면서 지시에 따라 동작을 세밀하게 이끌어내는 **Steerability**와 창발적 조작 능력까지 확인되었다.

---

## 3. Unlabeled Video 활용: LAPA와 V-JEPA 2-AC

여러 로봇의 원격조작 데이터를 모두 합쳐도 인터넷에 쌓인 비디오 규모에 비하면 여전히 절대량이 부족하다. 따라서 다음 단계에서는 Action Label이 없는 **Unlabeled Video**에서 행동 구조나 물리 동역학을 먼저 뽑아낸 뒤, 소량의 라벨링된 로봇 데이터로 실제 제어에 연결하는 방식이 쓰인다.

### 3.1 Latent Action 추론: LAPA
비디오에서 연속된 두 프레임 $(o_t, o_{t+1})$을 비교해 보면 명시적인 모터 명령은 없어도 화면 안에서 어떤 움직임이 일어났는지는 드러난다. **LAPA**는 이 성질을 이용해 학습을 3단계로 나눈다.

1. **Latent Action Discovery**: Action Label이 없는 비디오에서 연속 프레임 간 변화를 설명하는 이산 **Latent Action** 코드를 비지도 방식으로 발견한다. 실제로 코드북을 보면 앞·왼쪽, 오른쪽, 정지 등 움직임 방향에 대응하는 코드들이 자동으로 분리된다.
2. **Action Pretraining**: VLA 모델이 현재 프레임과 지시를 보고 실제 모터 명령 대신 이 Latent Action 코드를 예측하도록 대규모 Unlabeled Video로 사전학습한다.
3. **Robot Adaptation**: 마지막 단계에서만 소량의 라벨링된 Robot Action Data를 사용해 Latent Action 공간을 특정 로봇의 실제 관절·엔드이펙터 제어 명령으로 매핑한다.

### 3.2 Action-Conditioned World Model: V-JEPA 2-AC
LAPA가 프레임 변화에서 행동 코드를 추론하는 쪽이라면, **V-JEPA 2-AC**는 먼저 물리 동역학 자체를 비라벨 비디오로 학습해 두고 제어 계획에 활용하는 방식이다([World Models](./world-models-vla-and-science.md)의 JEPA 계열 확장).

1. **Video Pretraining (V-JEPA 2)**: 픽셀을 일일이 복원하지 않고 Latent Space에서 미래 표현을 예측하는 방식으로 대규모 Unlabeled Video에서 물리적 움직임과 객체 상호작용 표현을 사전학습한다.
2. **Action-Conditioned Prediction (V-JEPA 2-AC)**: 소량의 로봇 상호작용 데이터를 추가로 넣어, 현재 상태 표현과 후보 행동 $a_t$가 주어졌을 때 다음 잠재 상태 $\hat{z}_{t+1}$을 예측하도록 World Model을 적응시킨다.
3. **Robot Planning**: 실제 제어 시 목표 이미지(Visual Goal)가 주어지면 여러 후보 행동 시퀀스를 World Model 내부에서 롤아웃해 보고, 목표 표현에 가장 가깝게 도달하는 행동을 선택한다.

```text
[LAPA]        Unlabeled Video ─▶ Latent Action Discovery ─▶ VLA Pretraining ─▶ 소량 라벨로 Robot Adaptation
[V-JEPA 2-AC] Unlabeled Video ─▶ V-JEPA 2 물리 표현 학습 ─▶ Action-Conditioned World Model 적응 ─▶ Visual Goal Planning
```

---

## 4. Synthetic Trajectory 생성: Isaac Sim/Lab과 Cosmos·GR00T-Dreams

Unlabeled Video가 폭넓은 사전 지식을 제공하더라도, 휴머노이드 전신 제어나 실패 복구 동작, 특정 공장 부품 조립처럼 일반 영상에 드문 상호작용과 정밀한 Action Label은 여전히 모자란다. 이 공백을 메우기 위해 가상으로 **Synthetic Trajectory**를 대량 생산하는 파이프라인이 **물리 시뮬레이터**와 **생성형 비디오 월드 모델** 두 축으로 발전했다.

### 4.1 물리 기반 시뮬레이션: Isaac Sim & Isaac Lab → GR00T
NVIDIA의 **Isaac Sim**과 **Isaac Lab**은 GPU 가속 물리 엔진 위에서 가상 로봇과 물체의 충돌, 마찰, 중력을 시뮬레이션한다. 수천 개의 가상 환경을 병렬 실행하면 정확한 관절 상태와 Action Label이 완비된 궤적을 대규모로 수집할 수 있으며, 휴머노이드 파운데이션 모델 **GR00T**는 이렇게 확보한 시뮬레이션 궤적에 실제 로봇 시연 데이터를 결합해 학습한다.

### 4.2 생성형 비디오 월드 모델: Cosmos & GR00T-Dreams
물리 시뮬레이터는 라벨 정밀도 면에서 유리하지만, 새로운 작업이나 천·액체 같은 비정형 물체를 추가할 때마다 3D 에셋을 제작하고 물성을 수작업으로 세팅해야 하는 번거로움이 따른다. 생성형 접근은 비디오 월드 모델로 장면을 직접 생성해 이 작업 비용을 줄인다.

1. **Video World Models (Cosmos)**: `"Pour the cup into the box"` 같은 프롬프트와 초기 장면을 조건으로, 로봇이 물리 작업을 수행하는 다양한 합성 비디오를 생성한다.
2. **Action Recovery (GR00T-Dreams)**: 생성된 비디오 프레임들로부터 역동역학 기반 **Action Recovery** 모델을 적용해 학습에 쓸 수 있는 합성 로봇 궤적을 추출한다.
3. **Data Augmentation**: 3D 씬 제작 파이프라인을 매번 거치지 않고도 새로운 태스크, 배경, 물체 조합에 대한 학습 데이터를 빠르게 확장할 수 있다.

| 비교 항목 | 물리 시뮬레이션 (Isaac Sim / Lab) | 생성형 비디오 월드 모델 (Cosmos + GR00T-Dreams) |
|---|---|---|
| **생성 기반** | 명시적 물리 엔진 + 3D 에셋 시뮬레이션 | 비디오 월드 모델 기반 장면 합성 |
| **Action Label 확보** | 시뮬레이터 내부에서 정확한 관절·토크 값 직접 기록 | 생성된 비디오에서 Action Recovery로 역추정 |
| **유리한 상황** | 대규모 병렬 수집, 물리 일관성과 정밀 라벨이 필요한 제어 | 3D 씬 구축 비용이 큰 신환경·비정형 물체 데이터 증강 |
| **제약** | 3D 에셋 제작 비용, 접촉·마찰 모델의 현실 오차 | 물리적으로 어긋나는 생성 아티팩트 및 복원 행동 오차 가능 |

---

## 5. Sim-to-Real Gap, 안전성, 그리고 Gemini Robotics 2.5

시뮬레이터나 합성 비디오에서 높은 성공률을 얻었더라도, 실제 하드웨어에 정책을 올리는 순간 **Sim-to-Real Gap (Reality Gap)** 때문에 실패하는 경우가 잦다. 시뮬레이션이 완전히 재현하지 못하는 마찰 계수와 유연체 변형, 실제 카메라의 모션 블러·반사광·센서 노이즈, 시나리오에 없던 예기치 않은 장애물이 현실 환경에는 그대로 존재하기 때문이다.

실제 배포 파이프라인에서는 보통 세 가지 장치를 함께 적용해 이 간극을 줄인다.

1. **Domain Randomization**: 시뮬레이션 학습 중에 조명, 텍스처, 마찰 계수, 물체 질량, 카메라 각도, 제어 지연을 넓게 무작위화해 현실 환경이 학습 분포의 한 표본 안에 들어오도록 만든다(사진만으로 스케치 도메인에 일반화하려 했던 [PACS OOD 실험](../07-labs-and-case-studies/pacs-ood-domain-generalization.md)과 같은 원리가 물리 공간에 적용된 형태다).
2. **Real-World Adaptation**: 사전학습된 정책을 실제 하드웨어에서 모은 소량의 현장 데이터로 미세조정해 물리적 정밀도를 맞춘다.
3. **Safety Monitoring**: 디지털 에이전트는 실수하면 롤백하면 되지만, 물리 로봇은 오동작 한 번이 장비 파손이나 안전사고로 이어질 수 있으므로 힘·토크 한계, 충돌 감지, 작업 영역 제한 같은 실시간 안전 감시 계층을 제어 루프와 병행해야 한다.

이러한 파이프라인이 실제 산업 현장에 적용된 사례가 **Gemini Robotics 2.5**다. 다양한 로봇 형태와 조작 작업에 대응하는 범용 VLA에 현장 적응(Real-World Adaptation)을 결합해 정교함(Dexterity), 신뢰성, 안전성을 끌어올렸으며, **Apollo 2** 휴머노이드 로봇이 Mercedes-Benz 공장 파일럿 테스트에서 **96% 작업 성공률**을 기록했다.

---

## 6. 데이터 확장 전략 비교

지금까지 다룬 네 가지 전략이 각각 어떤 병목을 해결하고 어떤 과제를 남기는지 표로 정리해보았다.

| 접근 전략 | 대표 시스템 | 주력 입력 자원 | 해결하는 병목 | 남은 과제 |
|---|---|---|---|---|
| **Web-to-Real & Cross-Embodiment** | RT-2, $\pi_0 \to \pi_{0.7}$ | 웹 VLM 데이터 + 다중 로봇 시연 | 의미적 일반화, 단일 로봇 데이터 부족, 이산 행동 정밀도 | 실로봇 시연 데이터의 절대량 확장 |
| **Unlabeled Video 학습** | LAPA, V-JEPA 2-AC | 대규모 인간·로봇 무라벨 비디오 | Action Label 없이 인터넷 비디오에서 동역학·Latent Action 사전학습 | Embodiment Gap 축소, Latent Action→실제 제어 매핑 정밀도 |
| **물리 기반 합성 데이터** | Isaac Sim / Lab, GR00T | 3D 가상 환경 + 물리 엔진 | 정밀한 Action Label의 대규모 병렬 생성 | Sim-to-Real Gap, 3D 에셋·접촉 모델링 비용 |
| **생성형 합성 데이터** | Cosmos, GR00T-Dreams | 비디오 월드 모델 + Action Recovery | 3D 씬 구축 없이 다양한 신규 태스크·환경 증강 | 물리적 일관성 검증, Action Recovery 오차 관리 |

---

### 관련 문서
- 이전: [Agentic AI: 아키텍처, 프로토콜(MCP·A2A), Harness Engineering, 자기 개선](./agentic-ai-and-harness.md)
- 기초 개념: [World Models, VLA, AI4Science](./world-models-vla-and-science.md)
- 동역학 모델링·제어 실습: [진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5)](../07-labs-and-case-studies/pendulum-world-model-control.md)
- 물리 법칙의 신경망 결합: [규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators](../08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md)
- 다음 테마: [XAI, Privacy, Fairness, Adversarial Security](../06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md)

[← 이전: Agentic AI와 Harness Engineering](./agentic-ai-and-harness.md) · [US6A 목차](../README.md) · [다음: XAI·프라이버시·공정성·보안 →](../06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md)
