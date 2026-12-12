---
title: Gradient Vanishing, 학습 안정화, Data Augmentation
description: 계층적 특징 표현과 t-SNE 시각화, 20층 신경망 기울기 소실 원인과 실험, Xavier·He 초기화, Residual Connection, BatchNorm과 LayerNorm, Data Augmentation(Mixup·CutMix), Synthetic Data와 TTA
course: US6A
theme: 02-deep-learning
order: 4
tags: [Deep-Learning, Vanishing-Gradient, ResNet, BatchNorm, LayerNorm, Data-Augmentation, TTA]
---

# Gradient Vanishing, 학습 안정화, Data Augmentation

딥러닝이 얕은 신경망을 넓게 쓰는 대신 은닉층을 깊게 쌓는 이유는 저수준 특징에서 고수준 의미 표현으로 단계적 추상화를 할 수 있기 때문이다. 실제로 학습된 다층 신경망에서 원본 784차원 입력부터 은닉층 1·2·3, 10차원 출력층까지의 특징을 t-SNE로 투영해 보면 층이 깊어질수록 표현이 어떻게 정리되는지 한눈에 보인다.

![t-SNE로 관찰한 신경망 층별 특징 표현의 진화](../assets/tsne-feature-evolution.png)

입력 공간(`Raw Input 784D`)에서는 클래스들이 서로 뒤엉켜 있지만, 은닉층을 지날수록 같은 클래스끼리 모이고 출력층에서는 선형 경계로도 갈릴 만큼 분리된 군집이 만들어진다. 그런데 막상 층을 깊게 쌓아 학습시켜 보면 역전파 과정에서 기울기 흐름이 무너져 학습 자체가 멈추는 문제가 생긴다. 깊은 네트워크를 안정적으로 학습시키는 기법과 일반화 성능을 끌어올리는 Data Augmentation·TTA까지 이어서 정리해보았다.

---

## 1. Gradient Vanishing과 Exploding

$L$층 신경망에서 입력층 가중치 $W_1$에 대한 기울기는 연쇄법칙에 따라 모든 중간 층의 야코비안(미분값)을 곱한 형태가 된다.

$$
\frac{\partial L}{\partial W_1}
= \frac{\partial L}{\partial a_L} \cdot
\left(\prod_{l=2}^{L} \frac{\partial a_l}{\partial z_l}\frac{\partial z_l}{\partial a_{l-1}}\right)
\cdot \frac{\partial a_1}{\partial W_1}
= \frac{\partial L}{\partial a_L} \cdot
\left(\prod_{l=2}^{L} f'(z_l)\, W_l\right)
\cdot \frac{\partial a_1}{\partial W_1}
$$

- **Gradient Vanishing (기울기 소실)**: 각 층의 $|f'(z_l) W_l|$가 $1$보다 작으면 깊이 $L$이 커질수록 곱이 지수적으로 $0$에 수렴한다. 대표적으로 Sigmoid의 도함수 최댓값은 $0.25$이므로, 가중치가 크지 않으면 20층만 거슬러 올라가도 $0.25^{20} \approx 10^{-12}$ 수준으로 기울기가 사라져 앞쪽 층 가중치가 사실상 갱신되지 않는다.
- **Gradient Exploding (기울기 폭발)**: 반대로 각 층의 곱이 $1$보다 계속 크면 기울기가 지수적으로 커져 파라미터가 발산하고 `NaN`이 뜬다.

### 20층 신경망 기울기 크기 실험
수업 실습 노트북에서 20층 MLP를 구성해 활성화 함수(Sigmoid vs ReLU)와 초기화 방식(Random, Xavier, He) 조합별로 층 깊이에 따른 평균 절댓값 기울기(로그 스케일)를 확인해보았다.

![20층 신경망의 활성화 함수·초기화 조합별 Gradient 크기 비교](../assets/vanishing-gradient-depth.png)

- **Sigmoid + Random**: 출력층(Layer 19)에서 $10^{-4}$ 수준인 기울기가 입력층(Layer 0)에 닿을 때 $10^{-27}$까지 떨어져 사실상 앞쪽 층은 얼어붙는다.
- **Sigmoid + Xavier / He**: 초기화를 손봐도 Sigmoid 도함수의 상한($0.25$) 때문에 입력층에서 $10^{-13} \sim 10^{-16}$으로 내려간다.
- **ReLU + Random**: 활성화 함수를 ReLU로 바꿔도 초기 분산이 맞지 않으면 층마다 기울기가 줄어든다.
- **ReLU + He**: 활성화 함수와 가중치 초기화 분산이 맞물려야 비로소 20층 전체에서 기울기가 $10^{-3} \sim 10^{-5}$ 구간으로 고르게 유지된다.

---

## 2. 깊은 신경망 학습 안정화 기법

### 2.1 Weight Initialization (Xavier vs He)
순전파의 활성화 분산과 역전파의 기울기 분산이 층을 지나도 일정하게 유지되도록 가중치 초기 분산을 입출력 뉴런 수($n_{\text{in}}, n_{\text{out}}$)에 맞춰 설정한다.

- **Xavier (Glorot) 초기화**: 대칭적인 선형·Sigmoid·Tanh 계열을 가정해 $\operatorname{Var}(W) = \frac{2}{n_{\text{in}} + n_{\text{out}}}$ (또는 $\frac{1}{n_{\text{in}}}$)로 초기화한다.
- **He (Kaiming) 초기화**: ReLU는 음수 절반을 $0$으로 잘라 출력 분산이 절반으로 줄어든다. 이를 보정하기 위해 분산을 2배로 키운 $\operatorname{Var}(W) = \frac{2}{n_{\text{in}}}$을 사용한다.

### 2.2 비포화 활성화 함수 (ReLU 계열)
ReLU($\max(0, x)$)는 양수 영역에서 미분값이 정확히 $1$이므로 포화로 인한 기울기 소실을 막아 준다. 다만 큰 학습률 등으로 특정 뉴런의 출력이 항상 음수에 머무르면 기울기가 $0$에 고정되어 복구되지 않는 **Dead ReLU**가 생길 수 있다. 이를 완화하기 위해 음수 영역에 작은 기울기 $\alpha$를 남기는 LeakyReLU($\max(\alpha x, x)$)나 부드러운 곡선 형태의 GELU, SiLU(Swish)가 널리 쓰인다.

### 2.3 Residual Connection (Skip Connection)
초기화와 ReLU만으로는 수십~수백 층 네트워크에서 발생하는 최적화 저하(Degradation)를 완전히 막기 어렵다. ResNet은 변환 블록 $F(x)$의 출력에 입력 $x$를 그대로 더하는 지름길 경로를 둔다.

$$
y = F(x) + x
$$

이 식을 $x$에 대해 미분하면 역전파 시 상수 항 $+1$이 생긴다.

$$
\frac{\partial L}{\partial x} = \frac{\partial L}{\partial y}\left(\frac{\partial F(x)}{\partial x} + 1\right)
$$

변환 블록의 기울기 $\frac{\partial F(x)}{\partial x}$가 작아져도 $+1$ 경로를 통해 상류 기울기 $\frac{\partial L}{\partial y}$가 앞쪽 층으로 직접 흘러 들어간다. 또한 네트워크가 항등 함수(Identity)를 배워야 할 때 가중치를 $0$으로만 보내면 되므로 최적화가 한결 수월해진다. 이 구조는 CNN뿐 아니라 [Transformer](../03-sequence-and-llm/transformer-architecture.md) 블록에서도 기본 구성으로 쓰인다.

### 2.4 Batch Normalization과 Layer Normalization
학습 중 앞 층 가중치가 바뀔 때마다 뒤 층이 받는 입력 분포도 계속 흔들린다. 정규화 계층은 각 층의 입력 분포를 평균 $0$, 분산 $1$로 맞춘 뒤 학습 가능한 파라미터 $\gamma, \beta$로 표현력을 복원한다.

$$
\hat{x} = \frac{x - \mu}{\sqrt{\sigma^2 + \epsilon}}, \qquad y = \gamma \hat{x} + \beta
$$

정규화 통계를 어느 축으로 계산하는지에 따라 성격과 쓰임새가 달라진다.

| 항목 | Batch Normalization (BatchNorm) | Layer Normalization (LayerNorm) |
|---|---|---|
| **통계 계산 축** | 미니배치 내 동일 채널(특징) 방향 | 개별 샘플 1개 내부의 전체 특징 차원 |
| **배치 크기 의존성** | 큼 (배치가 작으면 통계 노이즈 증가) | 없음 (배치 크기 $1$에서도 동일 동작) |
| **학습 vs 추론 차이** | 학습 시 배치 통계, 추론 시 저장된 이동 평균(Running Mean/Var) 사용 | 학습과 추론 동작이 동일 |
| **주요 사용처** | CNN (ResNet 등 비전 모델) | RNN, Transformer, LLM |

BatchNorm이 들어간 모델에서 평가할 때 `model.eval()`을 까먹으면 테스트 배치의 평균·분산을 그대로 써 버려 정확도가 엉뚱하게 흔들리거나 단일 샘플 추론에서 오류가 난다(실습하다 한 번쯤은 꼭 겪는 실수다).

---

## 3. Data Augmentation

구조와 정규화로 학습 자체는 안정화되었는데 검증 손실이 따라오지 않는다면 데이터 쪽으로 시선을 돌려야 한다. **Data Augmentation**은 레이블의 의미를 해치지 않는 변형을 학습 중 실시간으로 적용해 학습 데이터의 분포 범위를 넓힌다.

### 3.1 자주 쓰이는 증강 유형
- **기하 변환 (Geometric)**: `RandomHorizontalFlip`, `RandomResizedCrop`, 소폭 회전·이동·어파인 변환(`RandomAffine`)
- **광도·잡음 변환 (Photometric)**: `ColorJitter`(밝기·대비·채도·색조), `RandomGrayscale`, `GaussianBlur`, 가우시안 노이즈
- **가림 및 혼합 (Occlusion & Mixing)**:
  - **Cutout / RandomErasing**: 이미지 일부 사각 영역을 가려 모델이 한 국소 부위(예: 동물의 귀)에만 기대지 않게 유도한다.
  - **Mixup**: 두 샘플 $(x_a, y_a), (x_b, y_b)$를 비율 $\lambda \sim \text{Beta}(\alpha, \alpha)$로 선형 보간한다.
    $$
    \tilde{x} = \lambda x_a + (1 - \lambda) x_b, \qquad \tilde{y} = \lambda y_a + (1 - \lambda) y_b
    $$
  - **CutMix**: $x_b$에서 잘라 낸 사각 패치를 $x_a$에 덮어쓰고, 패치 면적 비율에 따라 원-핫 레이블을 혼합한다.

### 3.2 도메인 불변성과 증강 설계 시 주의점
증강은 실제 문제의 불변성(Invariance)과 어긋나면 오히려 독이 된다.
- 손글씨 숫자 분류(MNIST)에서 상하·좌우 반전을 넣으면 `6`과 `9`, `2`와 `5`의 정답 자체가 뒤바뀌어 성능이 떨어진다.
- 반대로 사진(Photo) 데이터만으로 학습해 스케치(Sketch) 도메인을 분류해야 하는 문제에서는 색상·질감 의존을 깨고 윤곽 정보를 쓰게 만드는 증강이 중요하다([PACS 도메인 일반화 실험](../07-labs-and-case-studies/pacs-ood-domain-generalization.md)에서 직접 검증해보았다).

```python
from torchvision import transforms

train_transform = transforms.Compose([
    transforms.RandomResizedCrop(224, scale=(0.7, 1.0)),
    transforms.RandomHorizontalFlip(p=0.5),
    transforms.ColorJitter(brightness=0.3, contrast=0.3, saturation=0.3, hue=0.05),
    transforms.ToTensor(),
    transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
])
```

---

## 4. Synthetic Data, Model Collapse, TTA

### 4.1 Synthetic Data와 Model Collapse
실제 데이터를 구하기 어려운 영역에서는 GAN이나 Diffusion으로 합성 샘플을 만들어 보강하기도 한다. 그러나 생성 모델이 출력한 데이터만으로 다음 세대 모델을 반복 학습시키면 실제 분포의 드문 사례(Tail)가 세대를 거듭하며 탈락하고 평균적인 출력으로만 수렴하는 **Model Collapse**가 생긴다. 합성 데이터를 쓸 때는 실제 데이터와 섞거나 다양성 지표를 같이 확인해야 한다([LLM 데이터 엔지니어링](../03-sequence-and-llm/llm-scaling-and-inference.md) 참고).

### 4.2 Test-Time Augmentation (TTA)
추론할 때 입력 이미지 한 장에 여러 변형(원본 + 좌우 반전 + 멀티 크롭 등)을 적용해 각 예측 확률이나 로짓을 평균 내는 방법이다. 추가 학습이나 앙상블 모델 없이 추론 분산을 줄일 수 있지만, 변형 횟수 $K$만큼 추론 지연시간과 연산량이 그대로 늘어나고 모델 상태에 따라서는 점수가 오히려 소폭 내려가는 때도 있어 검증이 필요하다.

---

## 5. 학습 문제 진단 요약

실습이나 과제에서 학습이 이상하게 굴러갈 때 점검해 볼 항목을 표로 정리해보았다.

| 관찰 증상 | 1차 점검 원인 | 대응 기법 |
|---|---|---|
| 층을 늘렸는데 학습 손실 자체가 내려가지 않음 | 기울기 소실·폭발, 초기화 불일치 | ReLU + He 초기화, Residual Connection, BatchNorm/LayerNorm, 학습률 조정 |
| 학습 중 손실이 `NaN`으로 발산 | 기울기 폭발, 높은 학습률 | Gradient Clipping, 학습률 감소, Warmup |
| 학습 손실은 낮지만 검증 손실이 높음 | 과적합 (데이터 부족·모델 과용량) | Data Augmentation, Dropout, Weight Decay, Early Stopping |
| 학습 성능은 정상인데 평가(`eval`) 성능만 급락 | `eval()` 누락 또는 증강/정규화 불일치 | `model.eval()` 확인, Train/Val 정규화 통계 일치 점검 |

---

### 관련 문서
- 이전: [신경망의 계산, 역전파, 과적합](./neural-nets-and-backprop.md)
- 다음: [CNN, Transfer Learning, Self-Supervised Learning](./cnn-transfer-and-ssl.md)
- 증강과 Style Mixing 실전 적용: [PACS 도메인 일반화 실험 (ASN4)](../07-labs-and-case-studies/pacs-ood-domain-generalization.md)

[← 이전: 신경망과 역전파](./neural-nets-and-backprop.md) · [US6A 목차](../README.md) · [다음: CNN·전이학습·SSL →](./cnn-transfer-and-ssl.md)
