---
title: 멀티모달 정렬과 VLM: CLIP, ImageBind, LLaVA, Chameleon, Omni
description: 멀티모달 AI의 과제 유형, CLIP Dual-Encoder와 Symmetric Cross-Entropy 대조학습·PyTorch 구현·Zero-Shot 분류, ImageBind와 Modality Gap, LLaVA Frozen Connector와 Visual Instruction Tuning, Modular vs Native(Chameleon), Video-VLM, Native Audio와 실시간 Omni-Modal AI
course: US6A
theme: 05-multimodal-and-agents
order: 13
tags: [Multimodal, CLIP, ImageBind, VLM, LLaVA, Chameleon, Video-VLM, Omni-Modal]
---

# 멀티모달 정렬과 VLM: CLIP, ImageBind, LLaVA, Chameleon, Omni

텍스트만 다루던 모델과 이미지만 보던 모델을 한 자리에 묶어, 오디오·비디오·센서까지 함께 처리하고 서로의 관계를 학습하는 시스템이 **멀티모달 AI(Multi-Modal AI)**다. 크게 보면 세 가지 유형의 문제를 다룬다.

- **Cross-Modal Retrieval**: 텍스트로 관련 이미지를 찾거나, 반대로 이미지로 설명 문장을 검색하는 작업(예: CLIP)
- **Generative Mapping**: 한 모달리티 입력으로 다른 모달리티 출력을 생성하는 작업(예: Text-to-Image, Text-to-Video)
- **Reasoning & Understanding**: 시각·청각 입력을 이해하고 질문에 답하는 작업(예: VQA, VideoQA, Audio-LM)

이 글에서는 서로 다른 모달리티를 공통 공간에 정렬하는 CLIP과 ImageBind에서 출발해, Vision Encoder와 LLM을 잇는 VLM, 통합 토큰화 모델, 그리고 비디오·실시간 오디오로 넘어가는 흐름을 정리해보았다.

![멀티모달 정렬에서 VLM, World Model, VLA, AI4Science로의 확장](../assets/multimodal-to-world-model.svg)

---

## 1. CLIP: 자연어 기반 멀티모달 정렬

### 1.1 Closed-Vocabulary 지도학습의 한계
ImageNet으로 학습된 전통적인 비전 분류기(ResNet 등)는 고정된 1,000개 이산 클래스(`Class 243` 같은 번호)만 맞힐 수 있다. 학습 목록에 없던 새 개념을 추가하려면 분류 헤드를 새로 붙이고 라벨 데이터를 다시 모아 재학습해야 하므로 확장성이 떨어진다.

**CLIP (Contrastive Language-Image Pre-training)**은 고정 클래스 번호 대신 `"A photo of a golden retriever playing in the park"` 같은 자연어 문장 자체를 감독 신호로 삼아, 이미지와 텍스트를 **Shared Embedding Space**에 정렬한다.

### 1.2 Dual-Encoder 구조와 Symmetric Cross-Entropy Loss
CLIP은 두 개의 독립 인코더와 학습 가능한 선형 투영 행렬로 구성된다.
- **Image Encoder ($E_i$)**: ViT 또는 ResNet으로 이미지를 벡터 $v_i$로 인코딩하고, 투영 행렬 $W_i$로 공통 차원 $d$에 매핑한다.
- **Text Encoder ($E_t$)**: Transformer로 텍스트를 벡터 $v_t$로 인코딩하고, 투영 행렬 $W_t$로 같은 차원 $d$에 매핑한다.

배치에 $N$개의 `(이미지, 텍스트)` 쌍이 들어오면 모든 조합을 내적해 $N \times N$ 유사도 행렬을 만든다. 대각선의 $N$개가 실제 짝인 Positive Pair이고, 나머지 $N^2 - N$개가 오답 조합인 Negative Pair가 된다.

유사도 점수는 L2 정규화된 벡터의 코사인 유사도에 학습 가능한 Temperature 파라미터 $\tau$를 곱해 계산한다.

$$
s_{i, j} = \cos(v_i, v_j) \cdot \exp(\tau)
$$

이후 행 방향(이미지 → 텍스트, $L_i$)과 열 방향(텍스트 → 이미지, $L_t$) 양쪽으로 Cross-Entropy 손실을 구해 평균 내는 **Symmetric Cross-Entropy Loss**를 최소화한다.

$$
L_i = -\frac{1}{N}\sum_{k=1}^{N} \log \frac{\exp(s_{k,k})}{\sum_{j=1}^{N}\exp(s_{k,j})}, \qquad
L_t = -\frac{1}{N}\sum_{k=1}^{N} \log \frac{\exp(s_{k,k})}{\sum_{i=1}^{N}\exp(s_{i,k})}, \qquad
L_{\text{total}} = \frac{L_i + L_t}{2}
$$

PyTorch로 손실 함수를 적어보면 꽤 간결하다.

```python
import torch
import torch.nn.functional as F

def clip_contrastive_loss(img_emb: torch.Tensor, txt_emb: torch.Tensor,
                          logit_scale: torch.Tensor) -> torch.Tensor:
    # img_emb, txt_emb: (N, d)
    img_emb = F.normalize(img_emb, dim=-1)
    txt_emb = F.normalize(txt_emb, dim=-1)
    logits = (img_emb @ txt_emb.T) * logit_scale.exp()   # (N, N)
    labels = torch.arange(logits.size(0), device=logits.device)
    loss_i = F.cross_entropy(logits, labels)             # Image -> Text
    loss_t = F.cross_entropy(logits.T, labels)           # Text -> Image
    return 0.5 * (loss_i + loss_t)
```

이 학습은 이미지 벡터와 텍스트 벡터를 물리적으로 똑같은 좌표에 겹쳐 놓기보다는, 같은 의미의 쌍이 높은 코사인 유사도 방향을 갖도록 정렬해 모달리티를 가로지르는 전역 의미 특징을 학습하게 만든다.

### 1.3 Zero-Shot Transfer
덕분에 CLIP은 별도 분류 층을 학습하지 않고도 처음 보는 클래스 목록에 바로 전이할 수 있다(분류 문제를 검색 문제로 바꾼 셈이다).
1. 후보 클래스 목록을 `"A photo of a {label}."` 형태의 문장으로 바꿔 Text Encoder에 통과시켜 라벨 임베딩을 만든다.
2. 테스트 이미지를 Image Encoder에 통과시켜 이미지 임베딩을 구한다.
3. 이미지 임베딩과 코사인 유사도가 가장 높은 텍스트 라벨을 최종 예측으로 선택한다.

### 1.4 공유 공간 확장(ImageBind)과 한계
모달리티가 $M$개로 늘어나면 모든 쌍을 따로 대조학습할 때 $O(M^2)$개의 쌍과 데이터셋이 필요하다. Meta AI의 **ImageBind**는 데이터가 가장 풍부한 **Image를 중심 허브(Hub & Spoke)**로 두고 텍스트, 이미지, 오디오, Depth, 열화상, IMU 6개 모달리티를 하나의 임베딩 공간에 연결했다. 덕분에 `(오디오, 텍스트)` 쌍을 직접 학습하지 않아도 이미지를 매개로 오디오 질의로 텍스트나 이미지를 검색하는 창발적 정렬(Emergent Alignment)이 일어난다.

다만 공유 임베딩 공간이라고 해서 만능은 아니다.
- **Modality Gap**: 정렬 학습을 끝내도 실제 임베딩 공간 안에서는 이미지 벡터와 텍스트 벡터가 서로 떨어진 군집 영역에 나뉘어 분포해, 완전한 상호 변환에는 제약이 남는다.
- **Information Loss**: 넓은 의미 일치(예: 오디오의 `"개 짖는 소리"`와 이미지의 `"개"`)에 맞춰 압축할수록 미세한 질감, 위치 좌표, 자세 같은 세밀한 구조 정보는 자연스레 탈락한다.

---

## 2. Vision-Language Model (VLM): 매칭에서 추론으로

CLIP은 이미지와 문장의 짝을 찾는 데는 유용하지만, `"이 이미지가 왜 어색해 보이는가"` 같은 복합 추론이나 자유로운 답변 생성은 하지 못한다. 그래서 지각을 맡는 사전학습 Vision Encoder와 추론·생성을 맡는 사전학습 LLM을 붙여 놓은 구조가 **VLM**이다.

### 2.1 Frozen Paradigm과 Connector (LLaVA 방식)
이미 대규모 데이터로 잘 학습된 Vision Encoder와 LLM을 처음부터 통째로 다시 학습하면 비용도 막대하고 기존 지식이 훼손되기 쉽다. **LLaVA** 같은 모듈형(Modular) VLM은 학습을 두 단계로 나눈다.

1. **Feature Alignment (Frozen Paradigm)**: Vision Encoder(시각 인식 보존)와 LLM(언어 지식 보존)을 모두 Freeze한 상태에서, 둘 사이를 연결하는 작은 **Connector (Projector / Adapter)**만 학습한다.
   $$
   H_v = W \cdot Z_v \quad (\text{선형 투영 또는 2층 MLP})
   $$
   Vision Encoder가 뽑은 시각 특징 $Z_v$를 LLM의 단어 임베딩과 같은 차원의 시각 토큰 시퀀스 $H_v$로 변환해 텍스트 지시문 토큰 $H_q$와 나란히 LLM에 넣는다.
2. **Visual Instruction Tuning**: 이미지와 다중 턴 질문·지시문 쌍으로 Connector(및 필요 시 LLM)를 미세조정해 이미지 기반 질의응답과 추론 형식을 익히게 한다.

---

## 3. Modular 방식과 Native Multimodality

LLaVA 방식은 기존 최상위 Vision Encoder와 LLM을 재활용할 수 있어 실용적이지만, 시각 특징을 언어 공간으로 사후 번역하는 단계에서 세밀한 시각 정보가 빠질 수 있다. 아예 처음부터 여러 모달리티를 하나의 모델 안에서 함께 학습하는 방향이 **Native Multimodality**다.

| 비교 항목 | Modular VLM (예: LLaVA) | Native Multimodality (예: Chameleon, Omni) |
|---|---|---|
| **구성 방식** | 별도 사전학습된 Vision Encoder + LLM을 Connector로 연결 | 처음부터 텍스트·이미지·오디오·영상을 단일 모델로 공동 사전학습 |
| **토큰 처리** | 시각 특징을 언어 공간으로 사후 투영 | **Unified Tokenization**으로 하나의 통합 토큰 스트림 처리 |
| **장점** | 학습 비용이 낮고 기존 백본을 쉽게 교체·재사용 가능 | 번역 단계 정보 손실이 없고 교차 모달 추론·인터리브 생성 가능 |
| **단점** | Connector 투영 과정에서 세밀한 시각 구조 손실 가능 | 방대한 멀티모달 데이터와 막대한 사전학습 연산 비용 필요 |

대표 사례인 Meta의 **Chameleon**은 텍스트와 이미지를 모두 이산 토큰으로 변환해 단일 Autoregressive Transformer 스트림으로 다룬다. 별도의 외부 Diffusion 모델을 붙이지 않고도 `[텍스트 토큰 → <Start Image> → 이미지 토큰 → <End Image> → 텍스트 토큰]`처럼 텍스트와 이미지가 번갈아 섞인(Interleaved) 문서를 한 번에 생성한다.

---

## 4. 동적 모달리티: Video-VLM, Native Audio, Real-Time Omni

정적인 이미지와 텍스트를 넘어 시간축이 흐르는 비디오와 오디오로 확장되면 연산량과 지연시간이라는 현실적인 제약이 따라붙는다.

### 4.1 Video-VLM과 Spacetime Attention
비디오는 $T$개 프레임의 시공간 데이터 $p(x_{1:T})$다. 고FPS 영상 몇 초만 되어도 수백 프레임이 쏟아지는데, 모든 프레임의 패치에 전부 Attention을 걸면 메모리와 연산량이 감당되지 않는다.
- **Naive Frame Stacking의 한계**: 프레임을 듬성듬성 뽑아 독립된 이미지처럼 VLM에 넣으면 각 장면의 정적 묘사는 되더라도 동작의 인과관계와 긴 시간 맥락을 놓친다.
- **Spacetime Attention**: 프레임 안의 공간 어텐션(Spatial MSA)과 프레임 사이의 시간 어텐션(Temporal MSA)을 분리·결합해 특징이 시간축에서 어떻게 바뀌는지 추적한다. 이를 통해 단순 묘사를 넘어 *"무엇이 일어났고, 왜 일어났으며, 다음에 무슨 일이 벌어질지"*를 추론하는 **VideoQA**로 확장된다.

### 4.2 Native Audio: 텍스트 경유 파이프라인의 한계
기존 음성 AI는 보통 `음성 → STT(텍스트) → LLM → TTS(음성)`의 3단 파이프라인을 거쳤다. 그런데 중간에 텍스트로 한 번 떨어뜨리는 순간 화자의 억양, 말 속도, 망설임, 감정 같은 비언어적 정보가 전부 날아가고 단계별 지연시간도 고스란히 누적된다.

**Native Audio 모델**은 텍스트 변환을 거치지 않고 오디오를 직접 토큰화한다.
- **Spectrogram 방식**: 오디오의 시간-주파수 스펙트로그램을 2D 이미지처럼 다뤄 비전 기반 토큰화를 적용한다.
- **Waveform (Native) 방식**: 오디오 파형을 신경망 코덱으로 이산 **Acoustic Token**으로 바로 양자화한다.

### 4.3 Audio-Visual Synchronization과 Real-Time Omni-Modal
컵이 깨지는 시각적 순간과 `"쨍그랑"` 소리의 시간 상관관계를 함께 학습(Cross-Modal Synchronization)하면, 텍스트·이미지·오디오·비디오를 가리지 않고 입력받아 원하는 모달리티로 출력하는 **Any-to-Any Omni-Modal** 시스템으로 이어진다.

정적 파일 업로드가 아니라 라이브 카메라 영상과 음성을 연속으로 처리하는 실시간 상호작용(예: Gemini Live)에서는 세 가지 시스템 조건을 동시에 맞춰야 한다.
1. **초저지연 (Low Latency)**: 대화 흐름이 끊기지 않을 정도의 실시간 응답 속도
2. **시청각 시간 동기화 (Temporal Synchronization)**: 영상 프레임과 오디오 스트림의 시점 정렬
3. **지속적 맥락 추적 (Context Tracking)**: 길어지는 라이브 스트림에서 과거 사건과 대화 기록 유지

참고로 VLM이 이미지를 제대로 보지 않고 언어적 통계 편향으로 답을 지어내는 환각 문제와 방어 기법(Visual Grounding, VCD)은 [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)에서 따로 정리해보았다.

---

### 관련 문서
- 대조학습 기초: [CNN, Transfer Learning, Self-Supervised Learning](../02-deep-learning/cnn-transfer-and-ssl.md)
- 다음: [World Models, VLA, AI4Science](./world-models-vla-and-science.md)
- VLM 환각과 Visual Contrastive Decoding: [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)

[← 이전: 차세대 생성 모델](../04-generative-ai/next-gen-generation.md) · [US6A 목차](../README.md) · [다음: World Models, VLA, AI4Science →](./world-models-vla-and-science.md)
