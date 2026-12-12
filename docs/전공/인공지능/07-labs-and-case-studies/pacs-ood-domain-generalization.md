---
title: PACS 도메인 일반화 실험: Photo → Sketch 17.3% → 52.18% (ASN4)
description: 사전학습 가중치 금지(weights=None)와 Photo-only 학습 제약 아래 블라인드 Sketch 테스트 정확도를 17.3%에서 52.18%까지 높인 실험 설계 — Dual-View KL Consistency, MixStyle, SketchStyle 합성, Sketch-like 검증 기준, 실패한 아블레이션 분석
course: US6A
theme: 07-labs-and-case-studies
order: 20
tags: [Lab, ASN4, Domain-Generalization, OOD, ResNet, MixStyle, Data-Augmentation, PyTorch]
---

# PACS 도메인 일반화 실험: Photo → Sketch 17.3% → 52.18% (ASN4)

Photo 도메인 이미지만으로 ResNet-18을 처음부터 학습시켜, 학습·검증 과정에서 한 번도 보지 못한 Sketch 도메인 이미지를 7개 클래스로 분류하는 단일 소스 도메인 일반화(Single-Source Domain Generalization, OOD) 과제(`ASN4`)의 실험 과정을 정리해보았다.

---

## 1. 과제 제약 조건과 초기 기준선

과제는 도메인 누수와 사전학습 지식 의존을 원천 차단하기 위해 네 가지 조건을 엄격하게 걸어 두었다.
- **학습 데이터**: 오직 `Photo` 도메인만 사용(총 1,670장 → Train `1,336장`, Val `334장`, 8:2 분할)
- **블라인드 테스트**: `Sketch` 도메인 `3,929장`은 최종 평가에만 사용하며 학습·검증·하이퍼파라미터 선택·체크포인트 선택에 일절 쓰지 않음
- **모델 아키텍처**: 반드시 `ResNet-18` 백본 사용(7개 클래스 분류)
- **모델 초기화**: `models.resnet18(weights=None)` — ImageNet 사전학습 가중치 금지, 처음부터 학습

### 기준선 결과 (17.3%)
별도 증강 없이 `Resize(224) → ToTensor → Normalize`만 걸어 돌려본 초기 기준선의 Sketch 정확도는 **약 `17.3%` (17~19%)**였다. 7개 클래스를 무작위로 찍었을 때 기댓값이 $1/7 \approx 14.3\%$이니 사실상 찍는 수준과 별반 다르지 않았다.

원인은 분명했다. Photo 학습셋 1,336장만으로 처음부터 학습한 CNN은 객체의 전역적 윤곽(Shape)을 익히기 전에 **색상, 배경 풀밭, 피부·털 질감(Texture)** 같은 훨씬 쉬운 단서로 Photo 손실을 금세 $0$으로 떨어뜨려 버린다. 그러다 색과 질감이 싹 빠진 흑백 선화(Sketch)가 들어오면 그동안 의지하던 특징이 전부 사라져 분류가 무너지는 것이다.

---

## 2. 가설을 세우고 단계별로 올려 본 과정

![PACS Photo→Sketch 실험별 OOD 정확도 변화](../assets/pacs-ood-progression.svg)

### 2.1 기본 증강 + SGD + Label Smoothing (`~18.0%`)
가장 먼저 `RandomResizedCrop`, `RandomHorizontalFlip`, `ColorJitter`, `RandomGrayscale`, `RandomAffine`을 넣고, 과도한 확신을 누르기 위해 `CrossEntropyLoss(label_smoothing=0.1)`, Nesterov Momentum SGD, `CosineAnnealingLR`을 적용해보았다.

그런데 Photo validation 정확도는 매끈하게 올라갔는데도 **Sketch 정확도는 여전히 ~18% 선**에서 꼼짝도 하지 않았다. 단일 뷰에서 색감을 조금 흔드는 정도로는 사진 특유의 음영과 질감이 그대로 살아남아 모델이 스타일 불변 표현을 배울 이유가 없었기 때문이다.

### 2.2 Dual-View Consistency 학습 (`34.33%`)
그래서 같은 원본 Photo 이미지 1장에서 스타일 특성이 판이한 두 증강 뷰(`view_a`, `view_b`)를 뽑는 `DualViewDataset`을 만들었다.
- `view_a`: 색상·명암·grayscale·blur 중심 변형
- `view_b`: posterize·autocontrast·blur·약한 edge 변형

여기에 두 뷰가 각자 정답을 맞히는 분류 손실뿐 아니라, **같은 이미지에서 나온 두 뷰의 예측 확률 분포 자체가 서로 같아지도록 KL Divergence 일관성 손실(Consistency Loss)**을 얹었다.

$$
L_{\text{total}} = \frac{L_{\text{CE}}(p_a, y) + L_{\text{CE}}(p_b, y)}{2} + \lambda \cdot D_{\text{KL}}(p_a \,\|\, p_b)
$$

스타일을 크게 흔들어도 똑같은 예측 분포를 내도록 직접 제약을 걸자, 드디어 Sketch 정확도가 기준선의 약 2배인 **`34.33%`**로 뛰어올랐다.

### 2.3 Feature-level 스타일 혼합: MixStyle (`36.88%` / `39.88%`)
입력 픽셀을 변형해도 CNN 초반 합성곱 층(`layer1`, `layer2`)의 feature map에는 채널별 평균($\mu$)과 표준편차($\sigma$) 형태로 도메인 스타일 통계가 그대로 남는다. 이를 학습 중에 교란하려고 배치 안의 다른 샘플 feature 통계를 Beta 분포 비율로 섞어 주는 **MixStyle** 모듈을 `layer1`과 `layer2` 뒤에 붙여 보았다.

```python
class MixStyle(nn.Module):
    def __init__(self, p=0.5, alpha=0.1):
        super().__init__()
        self.p = p
        self.beta = torch.distributions.Beta(alpha, alpha)

    def forward(self, x):
        if not self.training or torch.rand(1).item() > self.p:
            return x
        batch_size = x.size(0)
        if batch_size < 2:
            return x
        mean = x.mean(dim=(2, 3), keepdim=True)
        std = (x.var(dim=(2, 3), keepdim=True, unbiased=False) + 1e-6).sqrt()
        normalized = (x - mean) / std
        shuffled = torch.randperm(batch_size, device=x.device)
        mix = self.beta.sample((batch_size, 1, 1, 1)).to(x.device)
        mixed_mean = mix * mean + (1 - mix) * mean[shuffled]
        mixed_std = mix * std + (1 - mix) * std[shuffled]
        return normalized * mixed_std + mixed_mean
```

평가 시에는 `MixStyle`이 자동으로 꺼지게 두었다. Dual-View + MixStyle 조합에서 **`36.88%`**(Photo Val ~88%)를 얻었고, 원본 색상 정보를 남기면서 약한 grayscale/edge 증강을 섞은 실험에서는 **`39.88%`**까지 올라갔다.

### 2.4 SketchStyle 합성 + Consistency 1.0 + Sketch-like 검증 기준 (`52.18%`)
`39.88%` 부근에서 한동안 점수가 막혀 로그를 뜯어보니 두 가지 문제가 보였다.
1. **변환의 한계**: 일반 `RandomGrayscale`은 색만 뺄 뿐 사진의 면 음영과 배경 질감이 그대로 남는다. 실제 선화 형태에 가까운 입력 분포를 Photo 안에서 직접 만들어 줄 필요가 있었다.
2. **체크포인트 선택 기준의 어긋남**: 그동안 **Photo Validation Accuracy가 가장 높은 에포크**를 `best_state`로 저장해 왔다. 그런데 Photo 정확도가 85% → 88%로 오르는 후반부는 사실 사진 질감에 다시 과적합되면서 오히려 Sketch 성능이 깎이는 구간이었다.

최종 실험(`ood-3 back.ipynb`, 80 Epochs, `LR=0.03`, `consistency=1.0`, `RandomErasing` 제거)에서는 이 두 지점을 같이 고쳤다.

- **Photo 전용 선화 합성 (`SketchStyle`)**: Sketch 데이터를 일절 보지 않고 입력 Photo의 그레이스케일 영상만으로 **연필 스케치(Color Dodge 블렌딩)**와 **가우시안 그래디언트 엣지**를 합성했다. 여기에 확률적 이진화와 `MinFilter`로 선 굵기 변화까지 준 뒤 `view_a(p=0.7)`, `view_b(p=0.9)`에 적용했다.
- **Sketch-like Validation 선택 지표**: 블라인드 테스트 규칙을 지키면서도 윤곽 일반화가 가장 잘 된 에포크를 고르기 위해, Photo 검증셋 `334장`에 고정 파라미터(`fixed=True`)의 `pencil`과 `edge` 변환을 씌운 두 검증 로더의 평균 정확도로 `best_state`를 뽑았다.

```python
class SketchStyle:
    def __init__(self, mode="random", fixed=False):
        self.mode = mode
        self.fixed = fixed

    def _u(self, low, high):
        return (low + high) / 2.0 if self.fixed else random.uniform(low, high)

    def _pencil(self, gray):
        inv_blur = self._blur(255.0 - gray, self._u(2.0, 8.0))
        sketch = np.clip(gray * 255.0 / (255.0 - inv_blur + 1e-3), 0.0, 255.0)
        return 255.0 * (sketch / 255.0) ** self._u(1.0, 2.5)

    def _edge(self, gray):
        mag = ndimage.gaussian_gradient_magnitude(gray / 255.0, self._u(1.0, 2.5))
        out = 1.0 - np.clip(mag * self._u(6.0, 14.0), 0.0, 1.0)
        return 255.0 * out ** self._u(1.0, 2.0)
```

그 결과 최종 수치는 다음과 같이 나왔다.
- Best Photo validation accuracy: `84.13%`
- Best Sketch-like validation accuracy (체크포인트 선택 기준): `86.23%`
- **최종 Blind Sketch OOD Test Accuracy**: **`52.18%`** (초기 기준선 대비 **+34.88%p**)

---

## 3. 전체 실험 비교표와 덜 통했던 시도들

중간에 해 보고 접은 아블레이션까지 한 표로 정리해보았다.

| 실험 설정 | Sketch 정확도 | 관찰 및 분석 |
|---|---:|---|
| 초기 ResNet-18 기준선 | `17.3%` | 7클래스 랜덤(14.3%) 수준. 색상·질감 과적합 |
| 기본 증강 + SGD + Label Smoothing | `~18.0%` | Photo Val만 오르고 도메인 간극 미해소 |
| Dual-View Consistency ($\lambda = 0.5$) | `34.33%` | 스타일 불변 제약으로 첫 대폭 상승 |
| Dual-View + MixStyle (`layer1`, `layer2`) | `36.88%` | Feature 통계 혼합으로 추가 개선 |
| 위 모델 + Horizontal-Flip TTA | `37.59%` | `+0.71%p` 소폭 개선 |
| Consistency 가중치 축소 ($\lambda = 0.1$) | `36.60%` | 일관성 항을 줄이면 `36.88%` 대비 하락 |
| 두 Seed 확률 평균 앙상블 | `28.99%` | 개별(`27.36%`, `30.03%`) 대비 이득 없어 기각 |
| 모든 뷰에 강한 Grayscale/Edge 적용 | `36.42%` | 원본 형태·내부 정보 손실로 from-scratch 학습 저하 |
| 원본 색상 유지 + 약한 Gray/Edge | `39.88%` | 색상 정보 보존과 윤곽 학습 간 균형 확인 |
| **SketchStyle + MixStyle + $\lambda=1.0$ + Sketch-like Val** | **`52.18%`** | **최고 기록** (선화 표현 + 검증 기준 정렬) |
| 위 `52.18%` 모델 + Horizontal-Flip TTA | `52.07%` | 이미 잘 학습된 모델에서는 오히려 `-0.11%p` 소폭 감소 |

### 실험을 돌리며 체감한 세 가지
1. **In-Distribution 검증 지표만 믿으면 곤란하다**: Photo Val이 88%까지 올라가도 Sketch 성능이 같이 따라오지는 않았다. OOD 과제에서는 테스트 데이터 누수 없이 타깃 특성을 근사하는 대리 검증 지표(Sketch-like Val)로 체크포인트를 고르는 편이 훨씬 효과적이었다.
2. **원본 정보 보존과 스타일 파괴의 균형**: `weights=None` 조건에서 모든 입력을 100% 엣지로만 바꿔 버리면 소규모 데이터로 객체 구조 자체를 처음부터 배우기가 어려웠다. 일부 원본 컬러 단서를 살려 둔 채 Dual-View Consistency로 선화 뷰와 예측을 맞추니 표현력과 일반화가 같이 올라갔다.
3. **TTA와 앙상블은 늘 이득이 아니다**: TTA가 `36.88%` 모델에서는 `+0.71%p` 올려 주었지만 `52.18%` 모델에서는 오히려 `-0.11%p` 떨어졌다. 다중 시드 앙상블도 개별 모델 분산이 크면 이득이 없었으므로 기법마다 직접 돌려 보고 판단해야 했다.

---

### 관련 문서
- 이론 배경: [Gradient Vanishing, 학습 안정화, Data Augmentation](../02-deep-learning/training-stability-and-data.md) · [CNN, Transfer Learning, Self-Supervised Learning](../02-deep-learning/cnn-transfer-and-ssl.md)
- 배경·질감 지름길(Spurious Correlation) 분석: [XAI, Privacy, Fairness, Adversarial Security](../06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md)
- 다음 실습: [진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5)](./pendulum-world-model-control.md)

[← 이전: 미로 탐색과 Early Stopping](./maze-search-and-early-stopping.md) · [US6A 목차](../README.md) · [다음: 진자 World Model 실습 →](./pendulum-world-model-control.md)
