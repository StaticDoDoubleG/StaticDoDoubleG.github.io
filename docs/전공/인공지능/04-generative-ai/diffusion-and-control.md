---
title: Diffusion 모델과 조건 제어: DDPM, LDM, DiT, CFG, ControlNet
description: Forward/Reverse Diffusion과 닫힌 형태 x_t 유도, DDPM 노이즈 예측과 U-Net, Latent Diffusion(Stable Diffusion)과 DiT, Cross-Attention·CG·CFG, ControlNet과 Zero Convolution 정리
course: US6A
theme: 04-generative-ai
order: 11
tags: [Diffusion, DDPM, LDM, Stable-Diffusion, DiT, CFG, ControlNet, PyTorch]
---

# Diffusion 모델과 조건 제어: DDPM, LDM, DiT, CFG, ControlNet

[이전 글](./vae-and-gan.md)에서 다룬 VAE와 GAN은 한 번의 순전파로 복잡한 이미지 분포 $p_{\text{data}}(x)$를 곧바로 만들어내려다 보니 각각 뚜렷한 제약이 남았다. VAE는 학습은 안정적이지만 출력이 흐려졌고, GAN은 선명한 이미지를 뽑는 대신 학습이 자주 무너졌다. Diffusion은 이미지를 한 번에 생성하는 대신, 노이즈를 조금씩 섞었다가 다시 단계적으로 걷어내는 작은 문제 여러 개로 쪼개서 푸는 접근이다. DDPM의 기본 수식부터 Latent Diffusion(LDM), DiT, 그리고 생성 결과를 제어하는 CFG와 ControlNet까지 순서대로 정리해보았다.

---

## 1. Forward Diffusion과 Reverse Diffusion

원본 이미지 $x_0$에 아주 작은 가우시안 노이즈를 $T$번 반복해 더하면, 점차 원본 구조가 사라지고 표준 정규분포 $\mathcal{N}(0, I)$에 가까운 순수 노이즈 $x_T$가 된다. Diffusion 모델은 이렇게 노이즈가 쌓이는 과정(Forward)을 거꾸로 되감아 노이즈에서 이미지를 복원하는 과정(Reverse)을 학습하는 구조다.

### 1.1 Forward Process (Noising)
시점 $t = 1, 2, \dots, T$마다 미리 정해 둔 분산 스케줄 $\beta_t \in (0, 1)$에 따라 가우시안 노이즈를 조금씩 더한다. 이 과정 $q$에는 학습할 파라미터가 없으며, 정해진 규칙대로 입력에 노이즈를 섞기만 한다.

$$
q(x_t \mid x_{t-1}) = \mathcal{N}\left(x_t;\, \sqrt{1 - \beta_t}\, x_{t-1},\, \beta_t I\right)
$$

Reparameterization 형태로 풀어 쓰면 직전 시점의 신호 크기를 $\sqrt{1-\beta_t}$만큼 줄이고 새 노이즈 $\sqrt{\beta_t}\, \epsilon_t$를 더하는 식이 된다.

$$
x_t = \sqrt{1 - \beta_t}\, x_{t-1} + \sqrt{\beta_t}\, \epsilon_t, \qquad \epsilon_t \sim \mathcal{N}(0, I)
$$

### 1.2 임의 시점 $x_t$의 닫힌 식
학습할 때마다 $x_0 \to x_1 \to \dots \to x_t$를 $t$번 루프를 돌려 만들고 있으면 연산 낭비가 크다. 다행히 독립 가우시안 확률변수의 합이 여전히 가우시안($\mathcal{N}(0, \sigma_1^2 I) + \mathcal{N}(0, \sigma_2^2 I) = \mathcal{N}(0, (\sigma_1^2 + \sigma_2^2)I)$)이라는 성질을 이용하면 중간 과정을 건너뛸 수 있다. $\alpha_t = 1 - \beta_t$, $\bar{\alpha}_t = \prod_{s=1}^{t} \alpha_s$로 두면 $x_0$에서 임의의 시점 $t$를 한 번에 뽑아낼 수 있다.

$$
q(x_t \mid x_0) = \mathcal{N}\left(x_t;\, \sqrt{\bar{\alpha}_t}\, x_0,\, (1 - \bar{\alpha}_t)I\right)
$$

$$
x_t = \sqrt{\bar{\alpha}_t}\, x_0 + \sqrt{1 - \bar{\alpha}_t}\, \epsilon, \qquad \epsilon \sim \mathcal{N}(0, I)
$$

$t$가 $0$에 가까우면 $\bar{\alpha}_t \approx 1$이라 원본 $x_0$가 거의 유지되고, $t \to T$로 가면 $\bar{\alpha}_t \to 0$이 되어 순수 노이즈 $\epsilon$에 수렴한다. 이 식 덕분에 학습 시 배치마다 서로 다른 시점 $t$의 노이즈 이미지를 바로 만들어 쓸 수 있다.

### 1.3 Reverse Process (Denoising)
Forward 과정은 정해진 수식대로 노이즈만 더하면 끝나지만, 반대로 $x_t$에서 $x_{t-1}$로 되돌리는 실제 역분포 $q(x_{t-1} \mid x_t)$는 전체 데이터 분포를 알아야 계산할 수 있으므로 직접 구하기가 불가능하다. 대신 신경망 $p_\theta$가 각 시점의 작은 역전이를 가우시안으로 근사하도록 학습시킨다.

$$
p_\theta(x_{t-1} \mid x_t) = \mathcal{N}\left(x_{t-1};\, \mu_\theta(x_t, t),\, \Sigma_\theta(x_t, t)\right)
$$

이미지를 생성할 때는 $\mathcal{N}(0, I)$에서 순수 노이즈 $x_T$를 하나 샘플링한 뒤, $t = T, T-1, \dots, 1$ 순으로 신경망을 반복 통과시켜 노이즈를 조금씩 걷어내고 마지막 $x_0$를 얻는다.

---

## 2. DDPM: 노이즈 예측과 U-Net 백본

### 2.1 원본 대신 노이즈 $\epsilon$을 예측하는 목적 함수
**DDPM (Denoising Diffusion Probabilistic Model)**은 네트워크가 깨끗한 이미지 $x_0$나 평균 $\mu_\theta$를 직접 출력하게 하지 않고, 노이즈가 섞인 입력 $x_t$와 시점 $t$를 보고 **실제로 섞여 들어간 노이즈 $\epsilon$ 자체를 예측**하게 한다.

$$
L_{\text{simple}} = \mathbb{E}_{x_0, \epsilon, t} \left[ \left\| \epsilon - \epsilon_\theta(x_t, t) \right\|^2 \right]
$$

학습할 때 우리가 직접 샘플링해 섞은 정답 노이즈 $\epsilon$을 이미 알고 있기 때문에, GAN처럼 Discriminator와 경쟁하는 불안정한 학습이 아니라 안정적인 지도학습 MSE 회귀 문제로 바뀐다. 예측한 노이즈 $\epsilon_\theta(x_t, t)$를 앞의 닫힌 식에 대입하면 현재 시점에서의 원본 추정값 $\hat{x}_0$도 바로 역산할 수 있다.

$$
\hat{x}_0 = \frac{x_t - \sqrt{1 - \bar{\alpha}_t}\, \epsilon_\theta(x_t, t)}{\sqrt{\bar{\alpha}_t}}
$$

### 2.2 PyTorch DDPM 학습 예제
실제 학습 루프에서 손실을 계산하는 부분은 수식보다 훨씬 단순하다.

```python
def ddpm_train_step(model, x0, alpha_bar, T):
    B = x0.size(0)
    t = torch.randint(0, T, (B,), device=x0.device)          # 샘플마다 임의 시점 t 추출
    eps = torch.randn_like(x0)                               # 정답 노이즈 ~ N(0, I)
    ab = alpha_bar[t].view(B, 1, 1, 1)
    xt = ab.sqrt() * x0 + (1.0 - ab).sqrt() * eps            # 닫힌 식으로 x_t 생성
    eps_pred = model(xt, t)                                  # U-Net / DiT의 노이즈 예측
    return F.mse_loss(eps_pred, eps)
```

### 2.3 U-Net 백본과 추론 속도 문제
이미지 안에서 실제 물체의 질감과 가우시안 노이즈를 구분하려면 전체 구도와 픽셀 단위의 세부 윤곽을 같이 봐야 한다. 초기 Diffusion 모델들이 백본으로 **U-Net**을 채택한 이유가 여기에 있다.

- **Downsampling 경로**: 해상도를 줄이며 넓은 Receptive Field로 전체 형태와 의미를 파악한다.
- **Bottleneck**: 노이즈 입력의 전역 특징을 압축한다.
- **Upsampling 경로 + Skip Connection**: 해상도를 복원하면서 인코더 쪽의 세밀한 위치·윤곽 정보를 손실 없이 전달한다.
- **Time Embedding**: 현재 시점 $t$를 Sinusoidal 임베딩으로 변환해 각 블록에 주입한다. 같은 네트워크라도 노이즈가 짙은 초반 시점에서는 큰 구도를 잡고, 노이즈가 옅은 후반 시점에서는 세부 질감을 다듬도록 구분해 주는 장치다.

다만 학습과 추론 사이의 비대칭성이 꽤 크다. 학습할 때는 배치마다 임의의 시점 $t$ 하나만 뽑아 한 번 forward하면 끝나는데, 정작 추론할 때는 $T$부터 $0$까지 수십~수백 번을 순차적으로 돌려야 한다. 초기 DDPM처럼 1,000스텝을 그대로 밟으면 이미지 한 장 뽑는 데도 시간이 꽤 오래 걸린다(실사용하기엔 좀 답답한 수준이다). 이 추론 속도 문제가 이후 DDIM 같은 빠른 Sampler와 [Flow Matching](./next-gen-generation.md) 연구로 이어진다.

---

## 3. Latent Diffusion Models (LDM)과 DiT

### 3.1 LDM (Stable Diffusion): 잠재 공간에서의 Diffusion
추론 속도보다 먼저 실용화의 발목을 잡은 쪽은 연산량과 메모리다. $1024 \times 1024$ RGB 픽셀 공간에 그대로 U-Net과 Self-Attention을 올려 수십 스텝씩 돌리면 VRAM 소모와 계산량이 지나치게 커진다. 반면 사람 시각은 미세한 고주파 픽셀 변화보다 물체의 형태나 구도 같은 의미 구조에 훨씬 민감하므로, 굳이 모든 연산을 원본 픽셀 공간에서 반복할 필요가 없다.

**LDM (Latent Diffusion Model)**은 [VAE](./vae-and-gan.md)와 Diffusion을 결합해 반복 Denoising의 무대를 저차원 잠재 공간(Latent Space)으로 옮겼다.

1. **Compression**: 사전학습된 VAE Encoder로 이미지 $x$를 훨씬 작은 잠재 텐서 $z = E(x)$로 압축한다(예: $512 \times 512 \times 3 \to 64 \times 64 \times 4$).
2. **Latent Diffusion**: 픽셀 $x$ 대신 이 잠재 텐서 $z$에 노이즈를 섞고 조건부 Denoiser $\epsilon_\theta(z_t, t, c)$로 반복 Denoising을 수행한다.
3. **Decompression**: 복원된 $\hat{z}_0$를 VAE Decoder $\hat{x} = D(\hat{z}_0)$로 통과시켜 최종 픽셀 이미지를 얻는다.

공간 크기가 크게 줄어들면서 소비자용 GPU에서도 고해상도 이미지 생성을 돌려볼 수 있게 되었다. 물론 VAE가 한 번 압축했다 복원하는 단계가 끼어 있기 때문에 아주 작은 글자나 정밀한 선분 디테일이 다소 뭉개지는 트레이드오프는 감수해야 한다.

### 3.2 DiT (Diffusion Transformer)
잠재 공간으로 옮겨 연산 부담이 줄어들자, LDM의 백본 자체를 U-Net에서 **Transformer**로 교체한 **DiT**가 등장했다.

ViT와 마찬가지로 노이즈가 섞인 잠재 맵($I \times I \times C$)을 $p \times p$ 패치로 분할해 $T = (I/p)^2$개의 패치 토큰 시퀀스로 펼친 뒤(Patchification), 시점 $t$와 조건 $c$를 Adaptive LayerNorm(`adaLN`)이나 Cross-Attention 형태로 주입한다. Self-Attention 특성상 화면 양끝에 떨어진 객체 간 관계도 직접 모델링할 수 있고, LLM처럼 모델 크기와 연산량을 늘릴수록 생성 품질이 예측 가능하게 올라가는 Scaling 특성을 보여 **Sora**나 **Flux** 같은 최신 모델의 기반 구조로 쓰이고 있다.

---

## 4. 조건부 생성: Cross-Attention, CG, CFG

조건 없이 학습한 Diffusion은 훈련 분포에 있을 법한 임의의 이미지를 뽑아낼 뿐이므로, 사용자가 원하는 내용을 그리려면 텍스트 조건 $c$를 함께 넣어 주어야 한다. CLIP 같은 텍스트 인코더로 프롬프트를 임베딩 벡터 $c$로 변환한 뒤 Denoiser 블록 안에 **Cross-Attention**을 넣으면, 이미지 잠재 맵의 각 위치 토큰이 **Query($Q$)**, 텍스트 토큰이 **Key($K$)/Value($V$)** 역할을 맡아 이미지의 각 영역이 프롬프트의 관련 단어 정보를 참조하며 Denoising을 진행한다.

그런데 조건 $c$를 단순히 입력하기만 하면 모델이 프롬프트를 느슨하게 반영하고 무난한 평균적 이미지를 생성하는 경향이 있다. 이를 보완하기 위해 조건 반영 강도를 끌어올리는 **Guidance** 기법이 쓰인다.

### 4.1 Classifier Guidance (CG)
초기 방식은 노이즈가 섞인 이미지 $x_t$를 보고 클래스 $y$를 분류하는 외부 분류기를 별도로 학습시킨 뒤, 샘플링 시 분류기 기울기 $\nabla_{x_t} \log p_\phi(y \mid x_t, t)$를 Denoising 방향에 더해 주는 것이었다. 다만 모든 노이즈 레벨 $t$에서 정상 동작하는 별도 분류기를 학습해야 하는 부담이 크고, 자유로운 자연어 프롬프트를 고정된 클래스 라벨로 다루기도 어렵다.

### 4.2 Classifier-Free Guidance (CFG)
그래서 외부 분류기를 아예 없애고, **하나의 Diffusion 모델이 조건부 예측과 무조건부 예측을 모두 학습**하도록 바꾼 방식이 현재 표준인 **CFG**다.

학습 중 일정 확률(보통 10~20%)로 텍스트 조건 $c$를 빈 토큰 $\varnothing$으로 지우고 학습한다(Condition Dropout). 그러면 추론할 때 매 스텝마다 조건을 넣은 예측 $\epsilon_\theta(x_t, c)$과 조건을 뺀 예측 $\epsilon_\theta(x_t, \varnothing)$을 둘 다 구할 수 있고, 두 예측의 차이(프롬프트가 추가한 순수 방향)에 Guidance Scale $w$를 곱해 증폭한다.

$$
\hat{\epsilon}_\theta(x_t, c)
= \epsilon_\theta(x_t, \varnothing)
+ w \cdot \Big(\epsilon_\theta(x_t, c) - \epsilon_\theta(x_t, \varnothing)\Big)
$$

구현할 때는 조건부 입력과 무조건부 입력을 배치 차원으로 이어 붙여 한 번의 forward로 처리하면 간편하다.

```python
# CFG 추론 예제 (배치를 2배로 묶어 1회 forward로 처리)
eps_uncond, eps_cond = model(torch.cat([zt, zt]), torch.cat([t, t]),
                             torch.cat([null_emb, text_emb])).chunk(2)
eps_guided = eps_uncond + guidance_scale * (eps_cond - eps_uncond)
```

$w = 0$이면 무조건부 생성, $w = 1$이면 일반 조건부 생성이 된다. 실무에서는 보통 $w = 5 \sim 10$ 정도를 많이 쓰는데, 프롬프트 정합성은 확실히 좋아지지만 욕심내서 값을 너무 키우면 색감과 대비가 과장되고 생성 다양성이 크게 떨어진다(적당한 선에서 타협하는 게 낫다).

---

## 5. ControlNet: 공간 구조의 정밀 제어

텍스트 프롬프트와 CFG만으로는 인물의 정확한 관절 포즈나 건물의 윤곽선, 3D 깊이 배치를 고정하기 어렵다. 같은 문장을 넣어도 시드가 바뀌면 구도가 매번 달라지기 때문이다. **ControlNet**은 텍스트와 별개로 **Canny Edge(윤곽), OpenPose(자세), Depth Map(깊이), Segmentation Map** 같은 공간 구조 조건을 Diffusion 백본에 직접 주입해 이 문제를 푼다.

### 5.1 Locked Copy와 Trainable Copy
소규모 조건 데이터셋으로 수억 장으로 사전학습된 U-Net 가중치를 통째로 Fine-tuning하면 기존에 잘 그리던 범용 표현까지 같이 망가지기 쉽다(이른바 Catastrophic Forgetting이다). 그래서 ControlNet은 원본 U-Net 인코더를 복제해 두 브랜치로 나눈다.

- **Locked Copy**: 사전학습된 원본 Diffusion U-Net 가중치는 고정(Freeze)해 기존 지식을 그대로 보존한다.
- **Trainable Copy**: 복사된 브랜치 쪽에 Edge나 Pose 같은 공간 조건 $c_f$를 입력해 제어 특징을 학습하고, 각 해상도 출력을 원본 U-Net 디코더의 Skip Connection에 더해 준다.

### 5.2 Zero Convolution
Trainable Copy의 입력단과 출력 연결부에는 **가중치와 편향이 모두 `0`으로 초기화된 $1 \times 1$ Convolution(Zero Convolution)**을 둔다.

학습 0스텝에서 Zero Convolution의 출력은 정확히 `0`이므로, 초기에는 제어 브랜치가 원본 모델의 출력에 아무런 잡음도 섞지 않고 정상적인 사전학습 상태에서 출발한다. 역전파가 시작되면 입력과 기울기가 `0`이 아니므로 가중치가 점진적으로 Non-zero 값으로 갱신되면서 필요한 만큼의 구조 제어 신호가 메인 Denoising 네트워크로 전달된다.

역할을 나눠 보면 CFG는 *텍스트 조건을 얼마나 강하게 반영할지 조절하는 스케일*이고, ControlNet은 *외부 공간 조건을 네트워크 내부에 직접 넣는 어댑터*라고 생각하면 쉽다. 실제 파이프라인에서는 대부분 둘을 함께 사용한다.

---

## 6. Diffusion 파이프라인 정리

지금까지 살펴본 구성을 하나의 흐름으로 묶으면 다음과 같다.

$$
x \xrightarrow{\text{VAE } E} z_0
\xrightarrow{\text{add noise}} z_t
\xrightarrow{\epsilon_\theta(\cdot,\, t,\, c,\, \text{control})} \text{iterative denoising}
\xrightarrow{\text{VAE } D} \hat{x}
$$

각 구성 요소가 어떤 병목을 해결하려고 나왔는지 표로 정리해보았다.

| 기술 | 해결 대상 | 동작 방식 | 트레이드오프 / 한계 |
|---|---|---|---|
| **DDPM** | 복잡한 $p_{\text{data}}(x)$의 안정적 생성 | 노이즈 $\epsilon$ MSE 예측 + 반복 Denoising | 샘플링 스텝이 많아 추론이 느림 |
| **U-Net** | 다중 스케일 공간 노이즈 분리 | Down/Up-sampling + Skip Connection + Time Emb | 고해상도 반복 연산 비용, 장거리 확장성 한계 |
| **LDM** | 픽셀 공간 Diffusion의 메모리·연산 부담 | 사전학습 VAE 잠재 공간($z$)에서 Diffusion | VAE 압축·복원 시 미세 텍스트·선분 열화 |
| **DiT** | U-Net의 스케일링·전역 관계 한계 | 잠재 패치 토큰화 + Transformer 백본 | 큰 연산량과 대규모 학습 데이터 필요 |
| **CG** | 클래스 조건 반영 강화 | 노이즈 이미지 분류기 기울기 주입 | 모든 노이즈 레벨용 외부 분류기 학습 부담 |
| **CFG** | 분류기 없는 텍스트 정합성 강화 | 조건부/무조건부 예측 차이를 $w$배 증폭 | 큰 $w$에서 색감 과장 및 다양성 저하 |
| **ControlNet** | 포즈·윤곽·깊이 같은 정밀 공간 제어 | Locked/Trainable Copy + Zero Convolution | 조건 모달리티별 별도 어댑터 학습·보관 비용 |

이 구성으로 안정적인 학습과 정밀한 제어는 확보되었지만, SDE 기반 역경로가 휘어 있어 여전히 샘플링 스텝을 많이 밟아야 한다는 숙제가 남아 있다. 이 경로를 직선으로 펴는 **Flow Matching**과 이미지·텍스트·비디오 간 패러다임 통합 흐름(**VAR, LLaDA, Video Diffusion**)은 [다음 글](./next-gen-generation.md)에서 이어서 살펴보았다.

---

### 관련 문서
- 이전: [생성 모델 기초: 확률 분포 근사, KL Divergence, VAE, GAN](./vae-and-gan.md)
- 다음: [차세대 생성 모델: Flow Matching, VAR, LLaDA, Video](./next-gen-generation.md)
- Diffusion의 단백질 설계 응용(RFdiffusion): [World Models, VLA, AI4Science](../05-multimodal-and-agents/world-models-vla-and-science.md)

[← 이전: KL Divergence, VAE, GAN](./vae-and-gan.md) · [US6A 목차](../README.md) · [다음: 차세대 생성 모델 →](./next-gen-generation.md)
