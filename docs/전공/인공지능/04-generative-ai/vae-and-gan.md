---
title: 생성 모델 기초: 확률 분포 근사, KL Divergence, VAE, GAN
description: 판별 모델과 생성 모델의 차이, KL Divergence와 log p_θ(x) 최대화, VAE의 ELBO 유도·Reparameterization Trick·PyTorch 구현과 흐림 현상 원인, GAN의 Minimax 목적 함수·Non-Saturating Loss·학습 한계 정리
course: US6A
theme: 04-generative-ai
order: 10
tags: [Generative-AI, KL-Divergence, VAE, ELBO, GAN, PyTorch]
---

# 생성 모델 기초: 확률 분포 근사, KL Divergence, VAE, GAN

분류 모델과 생성 모델은 같은 신경망을 쓰더라도 근사하려는 확률 분포 자체가 다르다. 생성 모델은 주어진 입력의 라벨을 맞히는 대신 데이터의 확률 분포 $p_{\text{data}}(x)$ 자체를 학습해 새로운 샘플을 만들어 낸다. 생성 모델의 출발점이 되는 KL Divergence부터 VAE와 GAN의 수식 유도, 구현 시 자주 놓치는 디테일까지 정리해보았다.

![생성 모델 패러다임 개요](../assets/generative-paradigms.svg)

---

## 1. 판별 모델과 생성 모델

지도학습 이미지 분류기(예: ResNet)는 입력 이미지 $x$가 주어졌을 때 정답 클래스 $y$의 조건부 확률 $P(Y \mid X)$를 학습한다. 고양이와 강아지를 나누는 결정 경계(Decision Boundary)만 정확히 찾으면 되고, 고양이 이미지 자체의 픽셀 분포는 알 필요가 없다. 이런 모델을 **판별 모델(Discriminative Model)**이라 한다.

반면 **생성 모델(Generative Model)**은 실제 데이터가 따르는 확률 분포 $p_{\text{data}}(x)$ 자체를 모델 분포 $p_\theta(x)$로 근사한다.

예를 들어 $64 \times 64 \times 3$ RGB 이미지 한 장은 $12,288$차원 공간의 점 하나다. 이 공간의 대부분은 무작위 노이즈이고, 자연스러운 얼굴이나 고양이 이미지에 해당하는 점은 아주 좁은 저차원 영역(Data Manifold)에 모여 있다. 생성 모델 학습은 $p_\theta(x)$가 실제 데이터 영역에는 높은 확률 밀도를, 노이즈 영역에는 $0$에 가까운 확률 밀도를 갖도록 파라미터 $\theta$를 맞추는 과정이다.

생성 모델의 역할은 두 가지로 나뉜다.
- **Density Estimation (밀도 추정)**: 입력 $x$에 대해 $p_\theta(x)$ 값을 계산해 해당 데이터가 실제 분포에서 나왔을 가능성을 평가한다. 이상 탐지(Anomaly Detection) 등에 쓰인다.
- **Sampling (샘플링)**: 표준 정규분포 $\mathcal{N}(0, I)$처럼 뽑기 쉬운 분포에서 노이즈 $z$를 추출해 신경망에 통과시켜 새 데이터 $x_{\text{new}} \sim p_\theta(x)$를 생성한다.

---

## 2. KL Divergence와 $\log p_\theta(x)$ 최대화

$p_\theta(x) \approx p_{\text{data}}(x)$로 맞추려면 두 분포의 차이를 숫자로 잴 기준이 필요하다. 대표적인 지표가 **KL Divergence (Kullback-Leibler Divergence)**다.

$$
D_{\text{KL}}\big(p_{\text{data}} \,\|\, p_\theta\big)
= \mathbb{E}_{x \sim p_{\text{data}}} \left[ \log \frac{p_{\text{data}}(x)}{p_\theta(x)} \right]
= \underbrace{\mathbb{E}_{x \sim p_{\text{data}}}[\log p_{\text{data}}(x)]}_{\text{(A) 학습 데이터로 고정된 상수}}
- \underbrace{\mathbb{E}_{x \sim p_{\text{data}}}[\log p_\theta(x)]}_{\text{(B) 모델 파라미터 } \theta \text{로 제어}}
$$

수식을 나누어 보면 몇 가지 성질이 바로 드러난다.

1. **(A) 항은 제어할 수 없다**: $p_{\text{data}}(x)$는 주어진 데이터의 실제 분포로 $\theta$와 무관하므로 $\theta$에 대해 미분하면 $0$이다.
2. **KL 최소화 $\iff$ $\log p_\theta(x)$ 최대화**: 전체 $D_{\text{KL}}$을 줄이려면 (B) 항, 즉 실제 학습 데이터 $x$에 대해 모델이 부여하는 확률의 로그값 **$\log p_\theta(x)$ (log-likelihood)**를 최대화해야 한다.
3. **확률 분포의 합 제약**: $p_\theta(x)$는 전체 적분이 $1$인 확률 분포이므로 무한정 키울 수 없다. 학습 데이터가 존재하는 영역의 확률을 높이면 데이터가 없는 영역의 확률이 자연스레 줄어들어 $p_\theta$가 $p_{\text{data}}$에 가까워진다. 분류의 **Cross-Entropy Loss**도 정답 분포와 예측 분포 간 KL Divergence에서 상수 항을 뺀 형태다.
4. **비대칭성**: KL Divergence는 $D_{\text{KL}}(P \| Q) \neq D_{\text{KL}}(Q \| P)$이므로 대칭성이 필요한 수학적 거리(Metric)는 아니다.
   - **Forward KL** $D_{\text{KL}}(p_{\text{data}} \| p_\theta)$: $p_{\text{data}}(x) > 0$인 모든 영역을 $p_\theta(x)$가 빠짐없이 덮도록 유도한다(**Mode-covering**).
   - **Reverse KL** $D_{\text{KL}}(p_\theta \| p_{\text{data}})$: $p_{\text{data}}(x) \approx 0$인 곳에 $p_\theta(x)$가 확률을 두지 못하게 막아 여러 봉우리 중 하나에 집중하는 성향이 뚜렷하다(**Mode-seeking**).

### Explicit Density와 Implicit Density
$p_\theta(x)$를 다루는 방식에 따라 생성 모델은 크게 두 갈래로 나뉜다.
- **Explicit Density (명시적 밀도 모델)**: $p_\theta(x)$의 함수 형태나 하한을 직접 정의하고 $\log p_\theta(x)$ 또는 그 하한을 최대화한다. **VAE, Autoregressive 모델, Diffusion 모델**이 여기에 속하며, 계산 가능성을 위해 잠재 분포를 가우시안 $\mathcal{N}(0, I)$ 등으로 가정하는 경우가 많다.
- **Implicit Density (암묵적 밀도 모델)**: $p_\theta(x)$의 확률 밀도 식을 굳이 적지 않고, 노이즈 $z$를 데이터로 변환하는 샘플러를 직접 학습한다. **GAN**이 대표적이다.

---

## 3. VAE (Variational Autoencoder)

### 3.1 단순 Autoencoder를 생성 모델로 쓰기 어려운 이유
일반 Autoencoder는 인코더가 입력 $x$를 저차원 벡터 $z$로 압축하고, 디코더가 $z$에서 원본 $x$를 복원하도록 학습한다. 복원 용도로는 충분하지만 생성 모델로 쓰기에는 한계가 있다.

인코더가 입력 이미지를 잠재 공간(Latent Space)의 아무 좌표에나 흩어 놓기 때문이다. 예를 들어 숫자 `1`은 $(-5, 2)$ 부근에, 숫자 `7`은 $(10, -8)$ 부근에 모이고 그 사이는 학습 중 한 번도 지나가지 않은 빈 공간(Hole)으로 남는다. 추론 시 임의의 $z$가 이 빈 공간에서 뽑히면 디코더는 해당 좌표를 해석하지 못해 깨진 노이즈를 내뱉는다.

VAE는 잠재 변수 $z$를 고정된 점 대신 확률 분포로 다루고, 전체 잠재 공간이 표준 정규분포 $\mathcal{N}(0, I)$에 가깝게 모이도록 정규화해 이 빈 공간을 메운다.

### 3.2 계산 불가능한 적분과 근사 인코더 $q_\phi(z \mid x)$
데이터 $x$가 잠재 변수 $z$(표정, 조명 각도, 머리 색 등)로부터 생성된다고 가정하면 $p_\theta(x)$는 모든 $z$에 대한 적분으로 표현된다.

$$
p_\theta(x) = \int p_\theta(x \mid z)\, p(z)\, dz
$$

고차원 $z$ 전체에 대한 적분은 계산이 불가능(Intractable)하다. 베이즈 정리로 정의되는 실제 조건부 분포 $p_\theta(z \mid x)$ (True Posterior) 역시 분모에 $p_\theta(x)$가 들어 있어 직접 구할 수 없다.

$$
p_\theta(z \mid x) = \frac{p_\theta(x \mid z)\, p(z)}{p_\theta(x)} \quad (\text{분모 계산 불가})
$$

그래서 VAE는 구할 수 없는 $p_\theta(z \mid x)$를 인코더 신경망 **$q_\phi(z \mid x)$**로 근사한다. 인코더는 입력 $x$를 받아 잠재 가우시안 분포의 평균 $\mu_\phi(x)$와 분산 $\sigma_\phi^2(x)$를 출력한다.

### 3.3 ELBO (Evidence Lower Bound) 유도
$\log p_\theta(x)$는 $z$에 의존하지 않으므로 임의의 분포 $q_\phi(z \mid x)$에 대한 기댓값 형태로 쓸 수 있다.

$$
\log p_\theta(x) = \mathbb{E}_{z \sim q_\phi(z \mid x)}[\log p_\theta(x)]
$$

여기에 베이즈 정리 $p_\theta(x) = \frac{p_\theta(x \mid z)p(z)}{p_\theta(z \mid x)}$를 대입하고 분자·분모에 $q_\phi(z \mid x)$를 곱해 분리해보면 다음과 같이 정리된다.

$$
\begin{aligned}
\log p_\theta(x)
&= \mathbb{E}_{q_\phi(z \mid x)} \left[ \log \left( \frac{p_\theta(x \mid z)\, p(z)}{q_\phi(z \mid x)} \cdot \frac{q_\phi(z \mid x)}{p_\theta(z \mid x)} \right) \right] \\
&= \underbrace{\mathbb{E}_{q_\phi(z \mid x)}[\log p_\theta(x \mid z)]}_{\text{(1) Reconstruction Term}}
 - \underbrace{D_{\text{KL}}\big(q_\phi(z \mid x) \,\|\, p(z)\big)}_{\text{(2) Regularization Term}}
 + \underbrace{D_{\text{KL}}\big(q_\phi(z \mid x) \,\|\, p_\theta(z \mid x)\big)}_{\text{(3) 근사 오차 } \ge 0}
\end{aligned}
$$

KL Divergence는 항상 $0$ 이상이므로 (3) 항을 떼어내면 다음 부등식이 성립한다.

$$
\log p_\theta(x) \ge \mathcal{L}_{\text{ELBO}}(\theta, \phi; x)
= \mathbb{E}_{q_\phi(z \mid x)}[\log p_\theta(x \mid z)]
- D_{\text{KL}}\big(q_\phi(z \mid x) \,\|\, p(z)\big)
$$

직접 계산할 수 없는 $\log p_\theta(x)$ 대신 하한인 **$\mathcal{L}_{\text{ELBO}}$를 최대화**(손실 함수로는 $-\mathcal{L}_{\text{ELBO}}$ 최소화)하면, $\log p_\theta(x)$의 하한을 끌어올리는 동시에 인코더 $q_\phi(z \mid x)$가 실제 $p_\theta(z \mid x)$에 가까워진다.

### 3.4 ELBO 두 항의 역할과 닫힌 형태 계산
학습 손실 `Loss = Reconstruction Loss + KL Loss`의 두 항은 서로 다른 방향으로 균형을 맞춘다.

1. **Reconstruction Term ($\mathbb{E}_{q_\phi}[\log p_\theta(x \mid z)]$ 최대화)**  
   디코더 $p_\theta(x \mid z)$가 잠재 벡터 $z$에서 원본 $x$를 잘 복원하게 한다. 디코더 출력을 가우시안 평균으로 두면 픽셀 단위 **MSE**, 베르누이 확률로 두면 **Binary Cross-Entropy (BCE)**에 해당한다. 이 항만 있으면 인코더가 분산을 $\sigma \to 0$으로 줄이고 각 샘플을 멀리 떨어뜨려 일반 Autoencoder와 다를 바가 없어진다.
2. **Regularization Term ($D_{\text{KL}}(q_\phi(z \mid x) \| p(z))$ 최소화)**  
   인코더가 출력하는 분포 $\mathcal{N}(\mu, \operatorname{diag}(\sigma^2))$를 표준 정규분포 $p(z) = \mathcal{N}(0, I)$에 가깝게 묶어 둔다. 두 가우시안 분포 사이의 KL Divergence는 샘플링 없이 닫힌 식으로 바로 계산된다(잠재 차원 $D$).
   $$
   D_{\text{KL}}\big(\mathcal{N}(\mu, \sigma^2) \,\|\, \mathcal{N}(0, 1)\big)
   = -\frac{1}{2} \sum_{j=1}^{D} \left( 1 + \log(\sigma_j^2) - \mu_j^2 - \sigma_j^2 \right)
   $$
   이 항 덕분에 잠재 공간의 빈 공간이 줄어들고, 두 잠재 벡터 사이를 선형 보간해도 중간 이미지가 자연스럽게 이어진다.

### 3.5 Reparameterization Trick
인코더가 $(\mu, \log \sigma^2)$를 출력한 뒤 곧장 $z \sim \mathcal{N}(\mu, \sigma^2)$에서 샘플링하면, 확률적 샘플링 연산을 미분할 수 없어 손실 기울기가 인코더 파라미터 $\phi$로 넘어가지 않는다.

VAE는 무작위성을 학습 파라미터와 분리해 외부 노이즈 $\epsilon$으로 빼낸다.

$$
z = \mu + \sigma \odot \epsilon, \qquad \epsilon \sim \mathcal{N}(0, I)
$$

이제 $z$는 $\mu, \sigma$에 대한 결정론적 덧셈·곱셈 연산이 되며 $\frac{\partial z}{\partial \mu} = 1$, $\frac{\partial z}{\partial \sigma} = \epsilon$이므로 역전파 기울기가 인코더까지 정상적으로 전달된다.

### 3.6 PyTorch 구현 예제
분산 $\sigma^2$는 항상 양수여야 하므로 구현할 때는 인코더가 분산 대신 **$\log(\sigma^2)$ (`logvar`)**를 출력하게 두어 수치 안정성을 확보한다.

```python
import torch
import torch.nn.functional as F

def reparameterize(mu: torch.Tensor, logvar: torch.Tensor) -> torch.Tensor:
    # logvar = log(sigma^2) -> sigma = exp(0.5 * logvar)
    std = torch.exp(0.5 * logvar)
    eps = torch.randn_like(std)          # 외부 표준 정규 노이즈 ~ N(0, I)
    return mu + eps * std                # mu, std에 대해 미분 가능

def vae_loss(x_recon: torch.Tensor, x: torch.Tensor,
             mu: torch.Tensor, logvar: torch.Tensor) -> torch.Tensor:
    # 1) Reconstruction Loss (픽셀 복원 오차)
    recon_loss = F.mse_loss(x_recon, x, reduction="sum") / x.size(0)
    # 2) KL Divergence: -0.5 * sum(1 + log(sigma^2) - mu^2 - sigma^2)
    kl_loss = -0.5 * torch.sum(1 + logvar - mu.pow(2) - logvar.exp()) / x.size(0)
    return recon_loss + kl_loss
```

### 3.7 VAE 생성 이미지가 흐릿(Blurry)한 이유
VAE는 학습이 안정적이고 잠재 공간도 깔끔하게 정리되지만, 단독 이미지 생성기로 써 보면 경계가 뿌옇게 번지는 경향이 있다.

1. **픽셀 단위 MSE의 평균화 효과**: 같은 잠재 코드 $z$ 부근에 머리카락이 왼쪽으로 치우친 얼굴과 오른쪽으로 치우친 얼굴 두 가능성이 공존할 때, 픽셀 MSE는 둘 중 하나만 선명하게 골랐다가 틀리면 제곱 오차가 크게 커진다. 그래서 오차 기댓값을 줄이기 위해 두 경우의 픽셀 평균값을 출력하게 되어 경계가 흐려진다.
2. **단일 가우시안 사전 분포 제약**: 실제 데이터 분포는 여러 봉우리(Mode)를 갖는데, 인코더 분포를 단일 정규분포 $\mathcal{N}(0, I)$에 맞추는 과정에서 고주파 세부 정보가 손실된다.

이 때문에 고해상도 이미지 생성에서는 VAE를 단독 생성기보다는 [Latent Diffusion(Stable Diffusion)](./diffusion-and-control.md)의 이미지 압축·복원 모듈로 결합해 쓰는 경우가 많다.

---

## 4. GAN (Generative Adversarial Network)

### 4.1 구조와 Minimax 목적 함수
GAN은 $p_\theta(x)$를 수식으로 명시하거나 픽셀 MSE를 줄이는 대신, 두 신경망의 경쟁을 통해 생성 분포 $p_G$를 실제 분포 $p_{\text{data}}$에 맞춘다.

- **Generator ($G$)**: 저차원 노이즈 $z \sim p_z(z)$를 입력받아 가짜 데이터 $G(z)$를 생성한다. $D(G(z)) \to 1$이 되도록 $D$를 속이는 것이 목표다.
- **Discriminator ($D$)**: 입력(실제 $x$ 또는 가짜 $G(z)$)이 실제 데이터일 확률 $D(\cdot) \in (0, 1)$을 출력하는 이진 분류기다. 실제에는 $D(x) \to 1$, 가짜에는 $D(G(z)) \to 0$을 출력한다.

목적 함수는 제로섬 Minimax 게임 형태로 쓰인다.

$$
\min_G \max_D V(D, G)
= \mathbb{E}_{x \sim p_{\text{data}}(x)}[\log D(x)]
+ \mathbb{E}_{z \sim p_z(z)}[\log(1 - D(G(z)))]
$$

- **$D$의 업데이트 ($\max_D V$)**: 실제 데이터에서 $D(x) \to 1$로 $\log D(x)$를 키우고, 가짜 데이터에서 $D(G(z)) \to 0$으로 $\log(1 - D(G(z)))$를 키운다. 즉 실제=1, 가짜=0인 이진 교차 엔트로피(BCE) 분류 학습이다.
- **$G$의 업데이트 ($\min_G V$)**: 첫 항은 $G$와 무관하므로 둘째 항 $\log(1 - D(G(z)))$를 줄인다. $D(G(z)) \to 1$이 될수록 값이 작아진다.

$G$가 고정되었을 때 최적 판별자는 $D^*(x) = \frac{p_{\text{data}}(x)}{p_{\text{data}}(x) + p_G(x)}$이며, 이를 목적 함수에 대입하면 $G$를 최소화하는 과정은 두 분포 사이의 **Jensen-Shannon Divergence (JSD)**를 최소화하는 것과 같아진다. 수렴 시점에서는 $p_G = p_{\text{data}}$가 되고 판별자는 모든 샘플에 $D^*(x) = 0.5$를 출력한다.

### 4.2 구현 시 손실 함수 변경: Non-Saturating Loss
원래 식대로 $G$가 $\log(1 - D(G(z)))$를 최소화하면 학습 초반에 기울기 소실이 생긴다. 초기에는 $G$가 실제와 전혀 닮지 않은 노이즈를 만들기 때문에 $D$가 가짜를 손쉽게 걸러내 $D(G(z)) \approx 0$이 되는데, $f(u) = \log(1 - u)$는 $u \approx 0$ 부근에서 기울기가 작고($f'(0) = -1$), $u \to 1$에 가서야 가팔라진다. 학습이 가장 시급한 초반에 기울기가 약해져 $G$가 제대로 갱신되지 않는 것이다.

그래서 실제 구현에서는 최적화 방향은 같으면서 $D(G(z)) \approx 0$ 부근에서 훨씬 큰 기울기를 주는 **Non-Saturating Loss**를 쓴다.

$$
\max_G \mathbb{E}_{z}[\log D(G(z))] \quad\Longleftrightarrow\quad \min_G \mathbb{E}_{z}[-\log D(G(z))]
$$

PyTorch 학습 루프에서 $D$와 $G$를 번갈아 갱신하는 코드를 적어보았다.

```python
# 1) Discriminator 업데이트: 실제는 1, 가짜는 0으로 분류
opt_D.zero_grad()
real_pred = D(x_real)
fake_imgs = G(z).detach()              # D 학습 시 G로 기울기가 흐르지 않도록 분리
fake_pred = D(fake_imgs)
loss_D = F.binary_cross_entropy(real_pred, torch.ones_like(real_pred)) \
       + F.binary_cross_entropy(fake_pred, torch.zeros_like(fake_pred))
loss_D.backward()
opt_D.step()

# 2) Generator 업데이트 (Non-saturating loss: 가짜가 1로 판별되도록 유도)
opt_G.zero_grad()
fake_imgs = G(z)
fake_pred = D(fake_imgs)
loss_G = F.binary_cross_entropy(fake_pred, torch.ones_like(fake_pred))
loss_G.backward()
opt_G.step()
```

`D`를 업데이트할 때 `G(z).detach()`를 빼먹으면 `G`까지 계산 그래프가 살아 있어 메모리를 낭비하고 기울기가 섞이므로 꼭 분리해 줘야 한다.

### 4.3 GAN이 VAE보다 선명한 이유
1. **학습 가능한 손실 함수 (Learnable Loss)**: VAE의 픽셀 MSE는 여러 후보의 평균을 내도 손실이 줄어 흐려지지만, GAN에서는 $D$가 고차원 구조와 질감을 보고 진짜와 가짜를 가른다. 평균화된 흐릿한 이미지는 $D$가 곧바로 가짜로 잡아내므로 $G$는 선명한 고주파 디테일까지 만들어야 한다.
2. **가우시안 분포 가정 없음**: $p_\theta(x)$를 단일 가우시안 형태에 맞추지 않으므로 여러 봉우리가 존재하는 다봉(Multi-modal) 데이터 분포를 직접 표현할 수 있다.

### 4.4 GAN 학습의 주요 한계
- **학습 불안정성과 진동 (Oscillation)**: 단일 손실 함수를 내려가는 일반 경사하강법이 아니라 두 네트워크의 안장점(Saddle Point)을 찾는 문제다. $D$가 너무 빨리 앞서면 $G$의 기울기가 사라지고, $G$가 앞서면 $D$가 방향을 잃어 수렴하지 않고 진동한다.
- **Mode Collapse (모드 붕괴)**: 실제 데이터에 숫자 `0`~`9`가 골고루 있어도, $G$가 $D$를 가장 잘 속이는 숫자 `8` 한 가지 형태만 계속 뽑아내는 국소 전략에 빠질 수 있다. 개별 샘플은 선명하지만 분포 다양성이 무너진다.
- **밀도 평가 불가와 잠재 공간 공백**: Explicit Density 식이 없어 주어진 입력 $x$의 확률 $p_\theta(x)$를 계산할 수 없고, 인코더와 KL 정규화가 없어 잠재 공간 일부 영역에서 비정상 아티팩트가 생길 수 있다.

---

## 5. VAE와 GAN 비교

두 모델의 특성을 표로 정리해보았다.

| 비교 항목 | VAE (Explicit Density) | GAN (Implicit Density) |
|---|---|---|
| **학습 원리** | $q_\phi(z\mid x)$로 근사해 ELBO 최대화 | $G$와 $D$의 Minimax 적대적 학습 |
| **손실 함수** | 픽셀 복원 손실(MSE/BCE) + 가우시안 KL | 판별자 기반 BCE (구현 시 $-\log D(G(z))$) |
| **잠재 공간 구조** | 연속적, 보간 자연스러움, 인코더 포함 | 별도 인코더 없음, 공백·아티팩트 가능 |
| **분포 표현력** | 가우시안 가정(단봉 경향), Mode-covering | 분포 형태 가정 없음(다봉 표현 가능) |
| **생성 품질** | 경계가 흐릿함 (Blurry) | 선명함 (Sharp) |
| **학습 안정성** | 높음 | 낮음 (진동, 기울기 소실, Mode Collapse) |
| **밀도 평가 ($p_\theta(x)$)** | ELBO로 하한 추정 가능 | 불가능 |

VAE는 안정적인 학습과 연속적인 잠재 공간을, GAN은 선명한 생성 품질을 각각 보여 주었지만 둘을 동시에 챙기지는 못했다. 이후 등장한 [Diffusion 모델](./diffusion-and-control.md)은 노이즈를 조금씩 더하고 제거하는 반복 과정으로 안정적인 학습과 높은 생성 품질·다양성을 함께 끌어올렸다.

---

### 관련 문서
- 이전: [LLM 미세조정(PEFT), Alignment, RAG](../03-sequence-and-llm/peft-and-alignment.md)
- 다음: [Diffusion 모델과 조건 제어: DDPM, LDM, DiT, CFG, ControlNet](./diffusion-and-control.md)
- 생성 모델의 악용과 탐지(DeepFake·Watermarking): [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)

[← 이전: PEFT, Alignment, RAG](../03-sequence-and-llm/peft-and-alignment.md) · [US6A 목차](../README.md) · [다음: Diffusion과 ControlNet →](./diffusion-and-control.md)
