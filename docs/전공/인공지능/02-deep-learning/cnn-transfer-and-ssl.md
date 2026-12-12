---
title: CNN, Transfer Learning, Self-Supervised Learning
description: MLP의 이미지 처리 한계와 파라미터 계산, CNN의 귀납 편향·출력 크기 공식·수용 영역·풀링, Transfer Learning 전략과 Catastrophic Forgetting, Generative/Contrastive 자기지도학습(MAE, SimCLR, MoCo)
course: US6A
theme: 02-deep-learning
order: 5
tags: [CNN, Computer-Vision, Transfer-Learning, Self-Supervised-Learning, Contrastive-Learning]
---

# CNN, Transfer Learning, Self-Supervised Learning

앞선 글들에서 본 MLP는 입력을 1차원 벡터로 받아들이기 때문에 이미지처럼 2차원 공간 구조가 중요한 데이터에는 영 맞지 않는다. 합성곱 신경망(**CNN**)이 이 공간 구조를 어떻게 아키텍처에 녹여 내는지부터, 사전학습 가중치를 빌려 쓰는 **Transfer Learning**, 그리고 라벨 없이 표현을 익히는 **Self-Supervised Learning (SSL)**까지 순서대로 정리해보았다.

---

## 1. MLP로 이미지를 직접 다루기 어려운 이유

$224 \times 224$ 크기의 RGB 컬러 이미지를 일반 MLP에 넣으려면 먼저 $224 \times 224 \times 3 = 150,528$ 길이의 1차원 벡터로 펼쳐야(Flatten) 한다. 여기서 세 가지 문제가 곧바로 따라온다.

1. **파라미터 수 폭증**: 첫 번째 은닉층 뉴런이 $1,000$개만 되어도 첫 층 가중치만 $150,528 \times 1,000 \approx 1.5 \times 10^8$개(FP32 기준 약 600MB)가 된다. 데이터가 제한적이면 과적합을 피하기 어렵다.
2. **공간 구조 손실**: 2차원 이미지에서 바로 위아래로 맞닿아 있던 픽셀이 1차원 벡터에서는 가로 길이만큼 멀어져 인접성 정보가 구조적으로 깨진다.
3. **위치 이동에 대한 취약성**: 고양이 귀가 왼쪽 위에 있을 때 학습한 가중치가, 객체가 오른쪽 아래로 몇 픽셀만 이동해도 재사용되지 않아 모든 위치마다 같은 패턴을 따로 배워야 한다.

---

## 2. CNN의 구조와 동작 원리

CNN은 이미지가 가진 공간적 성질을 세 가지 귀납 편향(Inductive Bias)으로 아키텍처에 반영한다.

- **Local Connectivity (지역 연결성)**: 각 출력 뉴런은 전체 이미지가 아니라 $3 \times 3$, $5 \times 5$ 크기의 국소 영역(Kernel)만 입력으로 본다.
- **Parameter Sharing (가중치 공유)**: 동일한 커널 필터를 이미지 전체에 슬라이딩하며 적용한다. 예를 들어 3채널 입력에 $3 \times 3$ 필터 64개를 쓰는 층의 가중치 수는 $3 \times 3 \times 3 \times 64 = 1,728$개에 불과하다(MLP 첫 층 1.5억 개와 비교하면 차이가 압도적이다).
- **Translation Tolerance (이동 관용성)**: 같은 필터가 모든 좌표를 훑기 때문에 객체 위치가 이동해도 동일한 특징 패턴을 검출할 수 있다.

### 2.1 합성곱 출력 크기와 다중 채널 연산
입력 크기가 $H \times W$, 커널 크기가 $K$, 패딩이 $P$, 스트라이드가 $S$일 때 출력 Feature Map의 공간 크기는 다음과 같다.

$$
H_{\text{out}} = \left\lfloor \frac{H + 2P - K}{S} \right\rfloor + 1, \qquad
W_{\text{out}} = \left\lfloor \frac{W + 2P - K}{S} \right\rfloor + 1
$$

- **Padding ($P$)**: 입력 테두리에 보통 `0`을 채워 출력 해상도가 급격히 줄어드는 것을 막고, 가장자리 픽셀이 필터에 적게 노출되는 경계 정보 손실을 줄인다($K=3, S=1$에서 $P=1$이면 입력과 출력 크기가 그대로 유지된다).
- **Stride ($S$)**: 필터의 이동 보폭이다. $S=2$로 설정하면 별도의 풀링 없이도 공간 해상도를 절반으로 줄일 수 있다.
- **다중 채널 합성곱**: 입력 채널이 $C_{\text{in}}$이고 출력 채널(필터 개수)이 $C_{\text{out}}$이면, 각 필터의 크기는 $C_{\text{in}} \times K \times K$다. 즉 필터 하나가 공간 방향과 입력 채널 방향 전체를 함께 내적해 출력 Feature Map 1장을 만들고, 이런 필터가 $C_{\text{out}}$개 모여 $C_{\text{out}}$채널 출력을 생성한다.

### 2.2 Receptive Field (수용 영역)와 계층적 특징
**Receptive Field**는 깊은 층의 출력 픽셀 하나가 영향을 받는 원본 입력 이미지의 영역 크기다.
- $3 \times 3$ 합성곱을 2번 겹치면 $5 \times 5$ 합성곱 1번과 같은 수용 영역을 가지면서, 파라미터 수는 $2 \times 9 = 18$ 대 $25$로 줄어들고 중간에 비선형 ReLU를 한 번 더 넣을 수 있다(VGG가 작은 $3 \times 3$ 커널만 깊게 쌓은 이유다).
- 초반 층은 작은 수용 영역에서 모서리·선·색 대비를 추출하고, 풀링과 Stride를 거친 깊은 층은 넓은 수용 영역에서 질감·부분·객체 전체의 의미를 조합한다.

### 2.3 Pooling과 Global Average Pooling (GAP)
일반적인 CNN 파이프라인은 다음과 같은 형태를 따른다.

```text
Input (3×H×W) → [ Conv → BatchNorm → ReLU → Pooling ] × N → GAP / Flatten → Linear → Softmax
```

- **Max Pooling**: 영역 내 최댓값을 선택해 가장 두드러지게 활성화된 특징만 남긴다.
- **Average Pooling**: 영역 내 평균을 계산해 공간 정보를 부드럽게 요약한다.
- **Global Average Pooling (GAP)**: 마지막 Feature Map $(C, H', W')$을 거대한 1차원 벡터로 펼쳐 FC 층에 연결하는 대신, 각 채널 전체를 평균 내어 길이 $C$의 벡터로 만든다(ResNet 등). 마지막 분류 층의 파라미터 수를 크게 줄여 과적합을 완화한다.

---

## 3. Transfer Learning (전이학습)

ImageNet처럼 수백만 장 규모로 사전학습된 모델의 초반 특징 추출기(모서리, 텍스처, 기본 도형 필터)는 도메인이 바뀌어도 보편적으로 쓸모가 많다. **Transfer Learning**은 매번 무작위 가중치에서 시작하는 대신 이 사전학습 가중치를 초기값으로 삼아 목표 과제에 적응시키는 방식이다.

### 3.1 적용 절차와 상황별 전략
1. 사전학습 백본(예: ImageNet 사전학습 ResNet)의 가중치를 불러온다.
2. 기존 1,000클래스 출력층(`fc`)을 목표 과제의 클래스 수에 맞는 새 선형 층으로 교체한다.
3. 데이터 규모와 도메인 유사도에 따라 학습 범위를 결정한다.

| 목표 데이터 규모 | 원천(ImageNet)과의 유사도 | 권장 전략 |
|---|---|---|
| **적음** | 높음 (자연 사진 등) | 백본 전체 **Freeze**, 새 출력층(Head)만 학습 |
| **적음** | 낮음 (의료 X-ray, 위성 등) | 초반 층 Freeze + 중간/후반 일부만 작은 학습률로 제한적 Fine-tuning |
| **충분함** | 높음 | 백본은 작은 학습률, 새 Head는 상대적으로 큰 학습률로 전체 Fine-tuning |
| **충분함** | 낮음 | 사전학습 가중치에서 시작하되 전체 층을 Fine-tuning (또는 처음부터 학습) |

### 3.2 주의점: Catastrophic Forgetting
목표 데이터가 적은 상태에서 사전학습 백본 전체를 큰 학습률로 갱신하면, 대규모 데이터에서 얻은 범용 시각 표현이 손상되고 소수 데이터에 과적합하는 **Catastrophic Forgetting**이 발생한다. 반대로 사전학습 가중치를 아예 못 쓰게 막아 두었을 때(`weights=None`) 소규모 데이터만으로 일반화 성능을 끌어올리기가 얼마나 까다로운지는 [PACS 도메인 일반화 실험](../07-labs-and-case-studies/pacs-ood-domain-generalization.md)에서 직접 겪어보았다.

---

## 4. Self-Supervised Learning (자기지도학습, SSL)

지도학습 전이학습의 출발점에는 결국 수백만 장에 사람이 라벨을 달아 놓은 데이터셋이 필요하다. 하지만 현실의 이미지·텍스트·영상 대부분은 라벨이 없다. **Self-Supervised Learning (SSL)**은 사람이 정답을 달지 않고 데이터 자체를 변형하거나 일부를 가려 학습 문제(**Pretext Task**)를 정의한 뒤, 여기서 얻은 인코더 표현을 다운스트림 분류·검출·검색에 재사용하는 접근이다.

### 4.1 Generative / Predictive 방식
입력 일부를 가리거나 변형해 원래 데이터를 복원·예측한다.
- **Autoencoder**: 입력을 저차원 잠재 표현으로 압축했다가 복원한다.
- **MAE (Masked Autoencoder)**: 이미지 패치의 높은 비율(예: 75%)을 마스킹하고 남은 패치만 보고 가려진 패치를 복원한다. 워낙 많이 가려져 있어 단순 인접 픽셀 보간으로는 풀 수 없으므로 객체 전체 형태를 이해해야 한다.
- **Jigsaw**: 이미지를 격자 조각으로 나누어 섞은 뒤 원래 배치를 예측한다.
- **언어 모델 (GPT / BERT)**: 앞선 토큰으로 다음 토큰을 예측하거나(`[NEXT]`), 가려진 토큰을 복원(`[MASK]`)한다.

### 4.2 Contrastive 방식 (대조학습)
픽셀을 복원하는 대신 표현 공간의 거리를 직접 학습한다.

1. 같은 원본 이미지 $x$에 서로 다른 무작위 증강(크롭, 색상 변형 등)을 적용해 두 뷰 $x_i, x_j$(**Positive Pair**)를 만든다.
2. 배치 내 다른 이미지에서 나온 뷰들을 **Negative Pair**로 둔다.
3. 인코더와 투영 헤드를 거친 벡터 $z_i, z_j$에 대해 Positive Pair의 코사인 유사도는 높이고 Negative Pair의 유사도는 낮추는 대조 손실(예: **InfoNCE / NT-Xent**)을 최소화한다.

$$
\ell_{i, j} = -\log \frac{\exp\big(\cos(z_i, z_j) / \tau\big)}{\sum_{k=1}^{2N} \mathbb{I}_{[k \neq i]} \exp\big(\cos(z_i, z_k) / \tau\big)}
$$

대표 모델로는 큰 배치로 Negative를 확보하는 **SimCLR**, 모멘텀 인코더와 큐를 쓰는 **MoCo**, Negative Pair 없이 중복 상관을 제거하는 **Barlow Twins**가 있다. 대조학습에서 주의할 점은 증강이 이미지의 의미(객체 정체성)를 깨지 않아야 한다는 것이다. 크롭이 지나쳐 배경만 남으면 엉뚱한 신호가 Positive Pair로 묶여 버린다.

이 대조학습 구조는 단일 이미지 표현 학습을 넘어 이미지와 텍스트를 하나의 임베딩 공간에 정렬하는 멀티모달 모델 [CLIP](../05-multimodal-and-agents/multimodal-alignment-and-vlm.md)으로 곧바로 이어진다.

---

### 관련 문서
- 이전: [Gradient Vanishing, 학습 안정화, Data Augmentation](./training-stability-and-data.md)
- 실습: [PACS 도메인 일반화 실험 (ASN4)](../07-labs-and-case-studies/pacs-ood-domain-generalization.md)
- 대조학습의 멀티모달 확장: [멀티모달 정렬과 VLM (CLIP)](../05-multimodal-and-agents/multimodal-alignment-and-vlm.md)
- 다음: [RNN, LSTM/GRU, Seq2Seq, Attention](../03-sequence-and-llm/rnn-to-attention.md)

[← 이전: 학습 안정화와 증강](./training-stability-and-data.md) · [US6A 목차](../README.md) · [다음: RNN과 Attention →](../03-sequence-and-llm/rnn-to-attention.md)
