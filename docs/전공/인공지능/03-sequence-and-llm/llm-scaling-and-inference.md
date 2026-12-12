---
title: LLM 아키텍처, Scaling Laws, 추론 메모리 최적화
description: BPE 서브워드 토크나이징 원리, Encoder/Encoder-Decoder/Decoder-only와 MoE, RoPE의 회전 기반 상대 위치 인코딩, Kaplan/Chinchilla/Inference-Optimal 스케일링, Grokking과 Model Collapse(G-Vendi), HBM 병목과 GQA·FlashAttention·vLLM PagedAttention
course: US6A
theme: 03-sequence-and-llm
order: 8
tags: [LLM, BPE, MoE, RoPE, Scaling-Laws, Grokking, FlashAttention, vLLM, GQA]
---

# LLM 아키텍처, Scaling Laws, 추론 메모리 최적화

[앞선 글](./transformer-architecture.md)에서 다룬 Transformer를 수십억~수조 파라미터 규모의 대규모 언어 모델(LLM)로 키우면 전혀 다른 종류의 엔지니어링 문제가 따라붙는다. 텍스트를 어떤 단위로 쪼갤지(BPE), 어떤 변형 아키텍처를 쓸지(Decoder-only, MoE, RoPE), 데이터와 파라미터를 어떤 비율로 키울지(Scaling Laws), 그리고 서빙할 때 GPU의 HBM 메모리 병목을 어떻게 줄일지(GQA, FlashAttention, vLLM)까지 순서대로 정리해보았다.

---

## 1. Sub-word Tokenization과 BPE (Byte-Pair Encoding)

문자열을 모델에 넣으려면 먼저 정수 ID 시퀀스로 분할(Tokenization)해야 한다.

- **Character-level (문자 단위)**: 어휘 크기가 작아 어휘 외 단어(OOV)는 안 생기지만, 문장 하나가 지나치게 긴 시퀀스로 풀려 긴 문맥을 다루는 연산량이 커진다.
- **Word-level (단어 단위)**: 의미 단위는 깔끔하지만 신조어, 복합어, 오타에서 곧바로 OOV가 발생하고 어휘 크기도 지나치게 커진다.
- **Sub-word (BPE)**: 두 극단의 절충안으로 현대 LLM의 사실상 표준이다. 자주 나오는 단어는 하나의 토큰으로 유지해 컨텍스트 창을 아끼고, 드문 단어는 형태소 조각(`'un' + 'happi' + 'ness'`)으로 분해해 OOV 없이 처리한다.

### BPE 병합 절차 예시
1. 초기 어휘를 개별 문자 집합으로 시작한다.
2. 말뭉치 전체에서 가장 자주 나란히 등장하는 두 토큰 쌍을 찾아 새 토큰으로 병합한다.
3. 목표 어휘 크기(예: 32k, 128k)에 도달할 때까지 반복한다.

단순 문자열 `aaabdaaabac`에 적용해 보면 다음과 같이 압축된다.
```text
초기:  aaabdaaabac
1단계: ZabdZabac     (Z = aa)
2단계: ZYdZYac       (Y = ab, Z = aa)
3단계: XdXac         (X = ZY, Y = ab, Z = aa)
```
단어 집합 `low, lower, newest, widest`로 학습하면 `es, est, lo, low, ne, new, ...` 등이 어휘에 등록된다. 이후 학습 때 보지 못한 `lowest`가 들어와도 문자 분해 후 병합 규칙을 적용해 `['low', 'est']`로 나누어 의미를 유추할 수 있다.

---

## 2. LLM 아키텍처 변형: Decoder-only, MoE, RoPE

### 2.1 Transformer 세 계열 비교

| 계열 | 대표 모델 | 어텐션 / 사전학습 목표 | 용도 및 특징 |
|---|---|---|---|
| **Encoder-only** | BERT, RoBERTa, ELECTRA | 양방향 Attention / Masked LM(빈칸 채우기) | 분류, 감정 분석, 텍스트 품질 필터링. 양방향 구조라 생성 시 KV Cache 재사용이 비효율적이어서 대규모 생성 주류에서 밀려남 |
| **Encoder-Decoder** | T5, BART | 입력 Encoder + 출력 Decoder(Cross-Attn) / 손상 텍스트 복원 | 기계 번역, 추상 요약 |
| **Decoder-only** | GPT, Llama, Mistral, Claude | 단방향 Causal Masked Attention / Next Token Prediction | 스케일링 효율, KV Cache 호환성, In-Context Learning 성능이 좋아 현대 LLM 표준 |

### 2.2 MoE (Mixture of Experts)
일반적인 Dense Transformer는 파라미터를 2배 키우면 토큰 하나당 연산량(FLOPs)도 그대로 2배 늘어난다. **MoE**는 각 층의 FFN을 여러 개의 독립 하위 네트워크(Experts $E_1, \dots, E_N$)로 바꾸고, 가벼운 **Gating Network (Router)**가 들어온 토큰마다 Softmax 확률을 계산해 **상위 Top-$K$개(보통 $K=1$ 또는 $2$)** 전문가만 활성화하는 희소(Sparse) 아키텍처다.

$$
y = \sum_{i \in \text{Top-}K} g_i(x)\, E_i(x)
$$

전체 파라미터 용량을 수조 단위까지 키우면서도 토큰 하나를 처리하는 실제 연산량과 추론 지연시간은 작게 유지할 수 있다. 다만 학습이 한쪽으로 쏠리면 라우터가 소수 전문가에게만 모든 토큰을 몰아주고 나머지 전문가는 놀게 되는 **Routing Collapse**가 생겨 사실상 단일 네트워크처럼 퇴화할 수 있다. 이를 막기 위해 전문가 간 토큰 분배를 고르게 유도하는 Load Balancing 보조 손실을 함께 최적화한다.

### 2.3 RoPE (Rotary Positional Embedding)
[원조 Transformer](./transformer-architecture.md)의 Sinusoidal 인코딩이나 학습형 절대 위치 임베딩(Learned PE)은 각 인덱스 $0, 1, \dots, L_{\max}-1$에 고정 벡터를 더하는 방식이라, 학습 시 본 최대 길이를 넘어가는 컨텍스트 확장에 취약하다.

**RoPE**는 위치 벡터를 임베딩에 *더하는* 대신, Query와 Key 벡터의 차원을 2차원 쌍으로 묶어 토큰 위치 $m$에 비례한 각도 $m\theta_i$만큼 복소 평면에서 **회전**시킨다.

$$
\begin{pmatrix} q'_{2i} \\ q'_{2i+1} \end{pmatrix}
= \begin{pmatrix} \cos m\theta_i & -\sin m\theta_i \\ \sin m\theta_i & \cos m\theta_i \end{pmatrix}
\begin{pmatrix} q_{2i} \\ q_{2i+1} \end{pmatrix}
$$

위치 $m$의 회전된 Query와 위치 $n$의 회전된 Key를 내적하면 회전 행렬의 성질($R_m^T R_n = R_{n-m}$)에 의해 **결과가 오직 상대 거리 $(m - n)$에만 의존**하게 된다. 덕분에 Linear Scaling이나 NTK-aware Scaling 같은 주파수 조정 기법으로 4k 길이로 학습한 모델의 컨텍스트 창을 128k 이상으로 늘릴 수 있다.

---

## 3. Scaling Laws, Grokking, Data Engineering

### 3.1 스케일링 철학의 세 단계
LLM 학습 자원을 모델 크기($N$)와 학습 토큰 수($D$)에 어떻게 나눌지에 대한 기준은 2020년 이후 세 번 바뀌었다.

| 시기 | 기준 | 철학 및 결과 |
|---|---|---|
| **Kaplan (OpenAI, 2020–2021)** | 파라미터 확대 중심 | 데이터보다 모델 크기 확대가 효율적이라 판단. 대형 파라미터 중심 모델 등장(GPT-3 175B, PaLM 540B) |
| **Chinchilla (DeepMind, 2022–2023)** | Compute-Optimal (~20 토큰/파라미터) | 기존 대형 모델 대부분이 크기 대비 데이터 부족(under-trained) 상태임을 입증. 파라미터와 데이터를 함께 키우는 균형 모델(Chinchilla, Llama 1) |
| **현대 (2024–현재)** | **Inference-Optimal** | 학습은 한 번이지만 추론은 수억 번 수행되므로 배포 비용을 낮추기 위해 작은 모델을 대량 데이터로 과잉 학습(Llama 3 8B: 1,875배 비율, Gemma 7B: 857배 비율) |

### 3.2 Grokking Phenomenon
모델이 학습 데이터를 완전히 외워 학습 정확도 100%, 검증 정확도 0% 근처의 과적합 상태에 도달한 뒤에도 최적화를 훨씬 오래 끌고 가면(예: $10^3$ 스텝에서 암기 완료 후 $10^5$ 스텝 부근), 어느 순간 검증 정확도가 갑자기 100%로 치솟는 **지연된 상전이(Delayed Phase Transition)** 현상이다. Weight Decay 같은 정규화 아래에서 모델이 단순 암기 회로보다 더 간결한 일반화 회로를 뒤늦게 찾아내는 현상으로 해석된다.

### 3.3 Data Engineering과 Model Collapse
웹 크롤링 원시 텍스트를 그대로 넣으면 성능이 형편없이 떨어진다. 데이터 정제는 보통 세 단계를 거친다.
1. **Deduplication (중복 제거)**: 동일·유사 문서 반복 노출을 빼서 일반화 대신 암기가 일어나는 현상을 줄인다.
2. **Heuristic Filtering**: 광고, 비정상 특수문자 비율, 지나치게 짧은 문장 등 저품질 문서를 규칙으로 걸러낸다.
3. **Model-based Filtering**: BERT 같은 소형 Encoder-only 분류기로 문서의 정보성 점수를 매겨 고품질 코퍼스만 추린다.

Microsoft(Phi 계열) 등이 보였듯 대형 모델(GPT-4 등)이 만든 고품질 **Synthetic Data**로 소형 모델 성능을 크게 끌어올릴 수 있다. 반면 인간 데이터 없이 **이전 세대 AI가 생성한 데이터만으로 재귀적 학습을 반복**하면 분포의 꼬리(희귀하고 다양한 표현)를 점점 잃고 평균적인 상투어만 남는 **Model Collapse (Degeneration Loop)**가 발생한다. 이를 미리 감지하기 위해 프록시 모델의 데이터셋 그래디언트를 랜덤 투영해 밀도 행렬의 엔트로피로 다양성을 측정하는 **G-Vendi Score**가 쓰인다.

---

## 4. HBM 메모리 병목과 추론 최적화 스택

LLM 학습과 추론은 하드웨어 병목의 성격이 정반대다.
- **Training**: 전체 시퀀스를 배치 단위로 묶어 큰 행렬 곱(GEMM)을 수행하므로 GPU 연산력(**TFLOPS**)이 병목인 **Compute-bound**다.
- **Decoding (추론 생성)**: 토큰을 한 개 뽑을 때마다 수십~수백 GB의 모델 가중치와 누적된 KV Cache를 HBM(고대역폭 메모리)에서 연산 유닛으로 읽어 와야 한다. 연산량 자체는 적은데 메모리 이동량이 압도적으로 커서 **HBM 대역폭(Memory Bandwidth)**이 병목인 **Memory-bound**가 된다.
  - **HBM Capacity (용량)**: 올릴 수 있는 최대 모델 크기와 컨텍스트 길이를 결정한다.
  - **HBM Bandwidth (대역폭)**: 토큰당 생성 시간(Time Per Token)을 결정한다.

![LLM 메모리 병목과 4계층 최적화 스택](../assets/llm-efficiency-stack.svg)

이 메모리 병목을 줄이기 위해 아키텍처, GPU 커널, 서빙 엔진의 세 계층에서 각각 최적화가 들어간다.

### 4.1 KV Cache 다이어트: MHA → MQA → GQA
[Transformer 글](./transformer-architecture.md)에서 계산해 보았듯 KV Cache는 시퀀스 길이가 길어질수록 모델 가중치보다 더 큰 HBM을 차지해 OOM(Out of Memory)을 유발한다.

Query 헤드를 줄이면 입력 질의에 대한 표현력 자체를 잃고 캐시 절감 효과도 없지만, 캐시에 저장되는 **Key와 Value 헤드를 여러 Query 헤드가 공유**하면 HBM 사용량과 대역폭 읽기량을 크게 줄일 수 있다.

| 구조 | Query 헤드 수 | KV 헤드 수 | HBM 소모 / 성능 특성 |
|---|---|---|---|
| **MHA (Multi-Head Attention)** | $H$ | $H$ (1:1 대응) | 표현력 최고, KV Cache 메모리·대역폭 소모 최대 |
| **MQA (Multi-Query Attention)** | $H$ | $1$ (전체 공유) | KV 메모리 $1/H$배로 최소, 추론 정확도 저하 가능 |
| **GQA (Grouped-Query Attention)** | $H$ | $G$ ($1 < G < H$, 그룹 공유) | MQA 수준의 메모리 효율 + MHA 수준의 추론 품질(Llama 3 채택) |

### 4.2 IO-Aware 커널: FlashAttention
표준 Attention 구현은 거대한 $N \times N$ 중간 행렬을 느린 HBM에 반복해서 쓰고 읽는다.
1. HBM에서 $Q, K$ 읽기 → $S = QK^T$ 계산 → **$S$를 HBM에 쓰기**
2. HBM에서 $S$ 읽기 → $P = \text{softmax}(S)$ 계산 → **$P$를 HBM에 쓰기**
3. HBM에서 $P, V$ 읽기 → $O = PV$ 계산 → $O$를 HBM에 쓰기

**FlashAttention**은 GPU 칩 내부에 있는 초고속 **SRAM(용량은 작지만 HBM보다 약 100배 빠름)**에 딱 맞는 크기(Tile)로 $Q, K, V$ 블록을 쪼개 불러온 뒤, 모든 연산을 단일 융합 커널(Kernel Fusion)로 SRAM 안에서 끝내고 최종 출력 $O$만 HBM에 기록한다.

여기서 까다로운 지점은 `Softmax`가 행 전체의 최댓값과 분모 합을 알아야 하는 Non-elementwise 연산이라는 것이다. FlashAttention은 블록을 순회하면서 현재까지의 행 최댓값 $m_i$와 지수 합 $l_i$를 유지하고, 새 블록에서 더 큰 최댓값이 나오면 기존 누적 출력 $O_i$를 보정 계수로 다시 스케일링하는 **Online Softmax**로 근사 없이 정확한 Attention 결과를 얻는다.

### 4.3 서빙 엔진 메모리 관리: vLLM과 PagedAttention
기존 LLM 서빙 엔진은 요청이 들어올 때 최대 생성 길이(예: 2,048 토큰)만큼 **연속된(Contiguous) GPU 메모리 블록**을 통째로 예약해 두었다. 실제 응답이 20토큰에서 끝나면 나머지 2,028슬롯이 그대로 버려지는 **내부 단편화(Internal Fragmentation)**와, 요청 사이의 쪼개진 빈 공간인 **외부 단편화** 때문에 실제 토큰 상태 저장에 쓰이는 비율이 20~40%에 그치는 일이 흔했다.

**vLLM**은 운영체제가 가상 메모리를 페이징(Paging)으로 관리하는 아이디어를 KV Cache에 옮겨 온 **PagedAttention**을 도입했다.
- 시퀀스의 KV Cache를 고정 크기 블록(Page, 예: 16토큰 단위)으로 나누어 물리 HBM의 **비연속 공간**에 필요할 때마다 동적으로 할당한다.
- 논리 블록 번호와 물리 블록 주소를 매핑하는 Block Table을 통해 Attention 커널이 흩어진 블록을 직접 읽어 계산한다.
- 프롬프트 접두사(Prefix)나 Beam Search의 공통 KV 블록은 복사하지 않고 물리 페이지를 공유(Copy-on-Write)할 수 있다.

덕분에 KV Cache 메모리 낭비가 거의 0% 수준(활용률 96%+)으로 떨어지고, 같은 GPU 서버에서 동시 처리 사용자 수와 처리량을 약 2배 이상 끌어올릴 수 있다.

---

### 관련 문서
- 이전: [Transformer 구조와 KV Cache](./transformer-architecture.md)
- 다음: [LLM 미세조정(PEFT), Alignment, RAG](./peft-and-alignment.md)
- 하드웨어 차원의 메모리 월 대응(LPU SRAM): [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)

[← 이전: Transformer와 KV Cache](./transformer-architecture.md) · [US6A 목차](../README.md) · [다음: PEFT, Alignment, RAG →](./peft-and-alignment.md)
