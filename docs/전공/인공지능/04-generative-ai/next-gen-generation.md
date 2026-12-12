---
title: 차세대 생성 모델: Flow Matching, VAR, LLaDA, Video
description: Diffusion SDE 경로의 비효율과 직선 ODE 기반 Flow Matching, 해상도별 AR 생성 모델 VAR(Next-Scale Prediction), 마스크 기반 텍스트 확산 모델 LLaDA, 3D Spatio-Temporal 비디오 생성과 생성 패러다임 수렴
course: US6A
theme: 04-generative-ai
order: 12
tags: [Flow-Matching, ODE, VAR, LLaDA, Video-Generation, Paradigm-Convergence]
---

# 차세대 생성 모델: Flow Matching, VAR, LLaDA, Video

오랫동안 생성 모델은 모달리티별로 역할 분담이 뚜렷했다. 이미지는 Diffusion이, 텍스트는 Autoregressive(AR) LLM이 맡는 구도였다. 그런데 [앞선 글](./diffusion-and-control.md)에서 본 Diffusion은 역경로가 휘어 있어 샘플링 스텝을 많이 밟아야 하고, 텍스트 AR은 한 토큰씩 순차 생성해야 해 추론 병렬화가 막혀 있다. 이 두 제약을 풀려는 시도들(Flow Matching, VAR, LLaDA)과 비디오 생성(Video Diffusion)으로 이어지는 흐름을 정리해보았다.

---

## 1. Flow Matching: 직선 ODE 경로와 속도장 학습

### 1.1 Diffusion SDE 경로의 비효율
DDPM의 역과정은 확률미분방정식(SDE) 관점에서 볼 때 노이즈 분포 $X_0$에서 데이터 분포 $X_1$까지 **확률적이고 굽은 경로**를 따라간다. 경로가 휘어 있고 매 스텝 무작위성이 섞이면 큰 간격으로 건너뛸 때 이산화 오차가 커지므로, 결국 수십~수백 번의 반복 Denoising을 밟아야 한다. 최종 품질과 별개로 노이즈에서 데이터로 이동하는 경로 자체가 돌아가는 셈이다.

### 1.2 직선 보간과 Velocity Field 학습
**Flow Matching**은 노이즈 샘플 $x_0 \sim \mathcal{N}(0, I)$와 실제 데이터 $x_1 \sim p_{\text{data}}$를 잇는 **직선 경로**와 그 위의 속도장(Velocity Field)을 직접 학습한다.

시간 $t \in [0, 1]$에서 가장 단순한 직선 보간 경로와 목표 속도는 다음과 같다.

$$
x_t = (1 - t) x_0 + t x_1, \qquad u_t(x_t \mid x_0, x_1) = \frac{d x_t}{d t} = x_1 - x_0
$$

$t = 0$일 때 순수 노이즈 $x_0$, $t = 1$일 때 원본 데이터 $x_1$이다. DDPM이 현재 상태 $x_t$에서 제거할 노이즈 $\epsilon$을 맞힌다면, Flow Matching은 현재 위치와 시간에서 데이터 분포 쪽으로 이동할 **속도 벡터 $v_\theta(x_t, t)$**를 맞힌다.

$$
L_{\text{FM}} = \mathbb{E}_{t,\, x_0,\, x_1} \left[ \left\| v_\theta(x_t, t) - (x_1 - x_0) \right\|^2 \right]
$$

실제로는 서로 다른 $(x_0, x_1)$ 쌍의 경로가 중간 위치 $x_t$에서 교차하므로, 신경망 $v_\theta(x_t, t)$는 개별 쌍의 직선을 암기하는 대신 해당 위치와 시점을 지나는 모든 경로의 평균적인 조건부 속도장을 학습한다.

### 1.3 ODE 적분 기반 생성
생성할 때는 상미분방정식(ODE)을 따라 $t = 0$에서 $t = 1$까지 ODE Solver(Euler, Heun, RK4 등)로 적분한다.

$$
\frac{d x(t)}{d t} = v_\theta(x(t), t), \qquad x(0) \sim \mathcal{N}(0, I)
$$

경로가 직선에 가깝고 속도장이 매끄러워 ODE Solver가 큰 간격 $\Delta t$로 움직여도 오차가 작다. 덕분에 기존 Diffusion보다 훨씬 적은 함수 평가 횟수(NFE)로 고품질 이미지를 뽑아낼 수 있다. 다만 생태계를 새로 짜는 것은 아니고, LDM의 잠재 공간, DiT 백본, CFG, ControlNet은 그대로 둔 채 학습 목적과 경로 정의만 직선 속도장으로 갈아 끼우는 구조다.

---

## 2. VAR (Visual Autoregressive Modeling): 이미지의 해상도별 AR 생성

### 2.1 픽셀 단위 AR의 한계와 Next-Scale Prediction
일반 Autoregressive 모델을 이미지에 그대로 얹어 왼쪽 위 픽셀(또는 패치 토큰)부터 오른쪽 아래까지 래스터 스캔 순서로 하나씩 예측하면, 토큰 수가 너무 많아 생성이 느리고 2차원 이미지의 공간적 계층 구조와도 어울리지 않는다.

**VAR**은 이미지 생성 순서를 개별 토큰 나열 대신 **저해상도에서 고해상도로 가는 Scale 단계(Coarse-to-Fine, Next-Scale Prediction)**로 재구성했다.

$$
r_1\,(1 \times 1) \;\longrightarrow\; r_2\,(2 \times 2) \;\longrightarrow\; r_3\,(4 \times 4) \;\longrightarrow\; \cdots \;\longrightarrow\; r_K\,(256 \times 256)
$$

1. $1 \times 1$: 이미지 전체의 거친 색감·구도·전역 의미를 단일 토큰으로 예측한다.
2. $4 \times 4$: 주요 객체의 대략적 위치와 형태를 분할한다.
3. 중간 해상도: 윤곽과 객체 간 공간 관계를 구체화한다.
4. $256 \times 256$: 최종 질감과 세부 디테일을 완성한다.

각 스케일 $r_k$ 안의 토큰들은 병렬로 한 번에 예측하되, 이전의 모든 저해상도 맵 $r_1, \dots, r_{k-1}$을 조건으로 다음 고해상도 맵 $r_k$를 예측하는 Autoregressive 구조다.

### 2.2 VAR의 장점
- **Efficiency**: 픽셀 단위 AR이나 수십~수백 스텝 Diffusion보다 훨씬 적은 스케일 단계(10단계 내외)로 이미지를 생성한다.
- **Scalability**: AR Transformer 구조이므로 모델 파라미터와 학습 데이터를 늘릴수록 손실과 품질이 예측 가능하게 좋아지는 Scaling Law를 보인다.
- **Zero-Shot Capability**: 언어 모델이 별도 학습 없이 문맥 조건만으로 새 과제를 풀듯, Next-Scale 예측을 학습한 VAR 역시 전용 파인튜닝 없이 **이미지 In-painting**과 **Out-painting** 같은 편집 작업을 수행할 수 있다.

---

## 3. LLaDA (Large Language Diffusion with mAsking): 텍스트의 Diffusion 생성

### 3.1 Causal AR 텍스트 모델의 구조적 제약
GPT 계열의 표준 언어 모델은 좌에서 우로 향하는 인과적(Causal) 분해를 따른다.

$$
p(x_{1:n}) = \prod_{i=1}^{n} p(x_i \mid x_{<i})
$$

Transformer 덕분에 *학습*은 전체 시퀀스를 병렬 처리할 수 있지만, *추론* 단계에서는 $i-1$번째 토큰이 확정되어야 $i$번째 토큰을 뽑을 수 있어 시퀀스 병렬 디코딩이 원천적으로 막혀 있다.

### 3.2 Masking as Diffusion
**LLaDA**는 이미지 Diffusion의 Denoising 아이디어를 **이산(Discrete) 텍스트 토큰 공간**에 옮겨 왔다. 연속 실수인 픽셀에 가우시안 노이즈를 더하는 대신, 텍스트 토큰을 확률적으로 특수 토큰 `[MASK]`로 치환하는 과정을 Forward Diffusion으로 정의한다.

- **Forward Process (점진적 마스킹)**: 노이즈 시점 $t \in [0, 1]$이 커질수록 더 많은 비율의 응답 토큰이 `[MASK]`로 가려진다.
  ```text
  t = 0:  [The, cat, sits, on, the, mat]
  t = 0.5:[The, MASK, sits, MASK, the, MASK]
  t = 1:  [MASK, MASK, MASK, MASK, MASK, MASK]
  ```
- **Reverse Process (병렬 언마스킹 및 리마스킹)**:
  1. 응답 영역 전체가 `[MASK]`인 $t=1$ 상태에서 시작한다.
  2. 양방향 어텐션(Bidirectional Context)을 쓰는 Mask Predictor가 **한 번의 Forward Pass로 모든 마스크 위치의 원래 토큰 분포를 동시에 예측**한다.
  3. 신뢰도가 높은 위치의 토큰은 확정하고, 아직 불확실한 위치만 다시 `[MASK]`로 되돌린(Remask) 뒤 다음 스텝에서 다듬는다.

### 3.3 장점과 남은 과제
한 번의 연산으로 여러 토큰을 병렬 복원할 수 있어 긴 응답 생성의 처리량(Throughput)을 높일 여지가 있고, 앞 문맥뿐 아니라 뒤 문맥까지 함께 참조(Bidirectional)할 수 있다. 다만 텍스트는 픽셀보다 토큰 간 문법·논리 결합이 훨씬 엄격하므로, 서로 의존하는 여러 토큰을 동시에 어긋나게 예측하면 문장 전체가 어색해진다. 어느 토큰을 먼저 확정하고 어느 위치를 다시 마스킹할지 정하는 스케줄링과 불확실성 측정이 관건이다.

---

## 4. Video Generation: 시공간 결합 분포 $p(x_{1:T})$

이미지 생성이 단일 프레임 분포 $p(x)$를 다룬다면, 비디오 생성은 시간축이 추가된 $T$개 프레임의 결합 분포 **$p(x_{1:T})$**를 모델링해야 한다.

### 4.1 Temporal Consistency (시간 일관성)
프레임 한 장 한 장의 화질이 아무리 높아도 시간축 일관성이 무너지면 바로 부자연스러운 영상이 된다. 자주 나타나는 실패 양상은 다음과 같다.
- 동일 객체의 외형·얼굴·손·의상이 프레임마다 슬금슬금 변형됨
- 조명과 그림자가 갑자기 바뀌거나 화면 전체가 깜빡임(Flickering)
- 물체가 한 프레임에서 사라지거나 물리 법칙 없이 위치가 튐(Warping)

### 4.2 Spatio-Temporal Latent Diffusion과 계단식 파이프라인
프레임을 따로따로 생성하지 않고, 비디오 전체를 3D 잠재 볼륨($\text{Width} \times \text{Height} \times \text{Time}$)으로 압축한 뒤 전체 시공간을 **동시에 Denoising**한다.

$$
\text{Video} \xrightarrow{\text{3D Encoder}} \text{Latent Volume }(W \times H \times T) \xrightarrow{\text{Joint Denoising}} \text{Denoised Latent} \xrightarrow{\text{Decoder}} \text{Video}
$$

여기서 3D는 공간 3차원이 아니라 가로($W$), 세로($H$), 시간($T$) 세 축을 뜻한다. 시간 길이가 길어질수록 메모리와 어텐션 비용이 급증하므로, 실전 비디오 생성 시스템은 저해상도·저프레임률 기본 생성 후 **Frame Interpolation(프레임 보간)**과 **Spatio-Temporal Super-Resolution(시공간 초해상화)** 단계를 순차 연결하거나 시공간 분리 어텐션(Factorized Attention)을 써서 비용을 통제한다.

평가 기준도 단일 이미지와 다르다. 프레임별 화질과 프롬프트 정합성 외에 객체 정체성(Identity) 유지, 동작의 물리적 자연스러움, 카메라 움직임의 일관성, Flickering 정도를 따로 따져야 한다.

---

## 5. 생성 패러다임의 수렴

지금까지 살펴본 네 가지 접근을 표로 비교해보았다.

| 모델 / 기법 | 대상 모달리티 | 생성 경로 및 단위 | 개선 지점 |
|---|---|---|---|
| **Flow Matching** | 이미지·비디오 (연속 공간) | 직선 보간 + ODE 속도장 적분 | 굽은 SDE 경로를 펴서 적은 스텝으로 생성 |
| **VAR** | 이미지 | $1\times 1 \to 256\times 256$ 해상도별 AR | 적은 생성 단계, Scaling Law, Zero-shot 편집 |
| **LLaDA** | 텍스트 (이산 공간) | `[MASK]` 기반 병렬 Denoising | Causal AR의 순차 병목 완화, 양방향 문맥 활용 |
| **Video Diffusion** | 비디오 | $W \times H \times T$ 3D 잠재 공동 Denoising | 공간 품질과 시간 일관성의 동시 모델링 |

과거의 `"이미지 = Diffusion, 텍스트 = AR"`이라는 구분은 점점 흐려지고 있다. VAR은 이미지에 AR의 스케일링 특성을 옮겨 왔고, LLaDA는 텍스트에 Diffusion의 병렬 복원 방식을 옮겨 왔다. 최근 멀티모달 파운데이션 모델은 모달리티별로 완전히 분리된 엔진을 두는 대신, 하나의 통합 Transformer 안에서 Next-Token Prediction, Masked Reconstruction, Continuous Flow/Diffusion 목적 함수를 데이터 성격에 맞게 섞어 쓰는 쪽으로 모이고 있다.

---

### 관련 문서
- 이전: [Diffusion 모델과 조건 제어: DDPM, LDM, DiT, CFG, ControlNet](./diffusion-and-control.md)
- 다음 테마: [멀티모달 정렬과 VLM: CLIP, ImageBind, LLaVA, Chameleon, Omni](../05-multimodal-and-agents/multimodal-alignment-and-vlm.md)
- 상호작용하는 비디오 시뮬레이터(Genie 4): [World Models, VLA, AI4Science](../05-multimodal-and-agents/world-models-vla-and-science.md)

[← 이전: Diffusion과 ControlNet](./diffusion-and-control.md) · [US6A 목차](../README.md) · [다음: 멀티모달 정렬과 VLM →](../05-multimodal-and-agents/multimodal-alignment-and-vlm.md)
