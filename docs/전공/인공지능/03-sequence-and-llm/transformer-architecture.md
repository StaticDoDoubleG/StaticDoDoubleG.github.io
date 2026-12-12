---
title: Transformer 구조와 KV Cache
description: RNN 대비 병렬 학습 구조, Sinusoidal Positional Encoding, Scaled Dot-Product Attention의 √d_k 분산 유도, Multi-Head Attention 텐서 차원 흐름과 PyTorch 구현, 다의어 'bank' 문맥 실험, Masked Self-Attention, KV Cache와 메모리 비용
course: US6A
theme: 03-sequence-and-llm
order: 7
tags: [Transformer, Self-Attention, Multi-Head-Attention, Masked-Attention, KV-Cache, PyTorch]
---

# Transformer 구조와 KV Cache

[앞선 글](./rnn-to-attention.md)의 RNN과 LSTM은 시점 $t$의 상태를 계산하려면 반드시 $t-1$이 끝나야 하므로, 시퀀스 길이에 걸쳐 GPU 병렬 연산을 살릴 수 없다. **Transformer**는 순환 연결을 아예 없애고, 시퀀스 내부 모든 토큰 쌍의 관계를 행렬 곱 기반 **Self-Attention**으로 한 번에 계산하는 구조다. 위치 인코딩부터 Multi-Head Attention 구현, 다의어 `'bank'` 실험, Masked Self-Attention, 그리고 추론 최적화의 출발점인 KV Cache까지 정리해보았다.

---

## 1. Positional Encoding

Self-Attention은 토큰 간 내적과 가중합만으로 이루어져 있기 때문에, 입력 순서를 뒤섞어도 각 토큰의 출력 벡터는 위치만 바뀔 뿐 값이 똑같다(Permutation Equivariance). 즉 아키텍처 자체에는 단어 순서 개념이 없다.

이를 보완하기 위해 토큰 임베딩에 위치별 벡터 **Positional Encoding**을 더해 준다. 원조 Transformer는 서로 다른 주기의 사인·코사인 파동을 썼다.

$$
PE(pos, 2i) = \sin\left(\frac{pos}{10000^{2i/d_{\text{model}}}}\right), \qquad
PE(pos, 2i+1) = \cos\left(\frac{pos}{10000^{2i/d_{\text{model}}}}\right)
$$

낮은 차원 인덱스 $i$에서는 파동이 빠르게 진동해 인접한 위치 차이를 구분하고, 높은 인덱스 $i$에서는 천천히 진동해 멀리 떨어진 위치 차이를 표현한다. 삼각함수의 덧셈 정리 덕분에 고정 오프셋 $k$만큼 이동한 위치 $PE(pos + k)$를 $PE(pos)$의 선형 변환으로 표현할 수 있다는 성질도 있다. 다만 절대 위치 기반 방식은 학습 시 본 최대 길이보다 긴 문장에 일반화하기 어려워, 최신 LLM에서는 Query와 Key를 회전시키는 **RoPE**가 주로 쓰인다([LLM 아키텍처와 추론 최적화](./llm-scaling-and-inference.md) 참고).

---

## 2. Scaled Dot-Product Attention

입력 토큰 시퀀스 $X \in \mathbb{R}^{L \times d_{\text{model}}}$에 학습 가능한 투영 행렬 $W_Q, W_K, W_V$를 곱해 $Q, K, V$를 만든 뒤 다음 연산을 수행한다.

$$
\text{Attention}(Q, K, V) = \text{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V
$$

### $\sqrt{d_k}$로 나누어 스케일링하는 이유
$q, k \in \mathbb{R}^{d_k}$의 각 원소가 평균 $0$, 분산 $1$인 독립 확률변수라고 가정해 보자. 두 벡터의 내적 $q \cdot k = \sum_{i=1}^{d_k} q_i k_i$의 평균과 분산은 다음과 같다.

$$
\mathbb{E}[q \cdot k] = 0, \qquad \operatorname{Var}(q \cdot k) = \sum_{i=1}^{d_k} \operatorname{Var}(q_i k_i) = d_k
$$

차원 $d_k$가 커질수록 내적값의 크기(표준편차 $\sqrt{d_k}$)가 커진다. 이 값을 그대로 Softmax에 밀어 넣으면 가장 큰 원소 하나에 확률이 $1$ 가까이 몰리고 나머지는 $0$에 붙어 버려 **Softmax 기울기가 $0$에 가까워지는 포화 현상**이 생긴다. $\sqrt{d_k}$로 나누어 내적의 분산을 $1$로 맞춰 주면 기울기 흐름이 안정적으로 유지된다.

---

## 3. Multi-Head Attention과 PyTorch 구현 예제

단일 Attention 연산만 쓰면 한 토큰이 문장 안의 다른 토큰들과 맺는 여러 관계(주어-동사 호응, 대명사 지시, 인접 수식 등)를 하나의 가중치 분포로 평균 내야 한다. **Multi-Head Attention (MHA)**은 $d_{\text{model}}$ 차원을 $H$개의 헤드($d_k = d_{\text{model}} / H$)로 쪼개 독립적인 부분 공간에서 Attention을 병렬 수행한 뒤 결과를 다시 이어 붙인다.

$$
\text{MHA}(Q, K, V) = \text{Concat}(\text{head}_1, \dots, \text{head}_H) W_O
$$

배치 크기 $B$, 시퀀스 길이 $L$, 모델 차원 $d_{\text{model}}$, 헤드 수 $H$일 때 텐서 모양이 어떻게 흘러가는지 PyTorch로 직접 적어보았다.

```python
import math
import torch
import torch.nn as nn
import torch.nn.functional as F

class MultiHeadSelfAttention(nn.Module):
    def __init__(self, d_model: int, num_heads: int):
        super().__init__()
        assert d_model % num_heads == 0
        self.h = num_heads
        self.d_k = d_model // num_heads
        self.qkv = nn.Linear(d_model, 3 * d_model)
        self.out_proj = nn.Linear(d_model, d_model)

    def forward(self, x: torch.Tensor, mask: torch.Tensor | None = None):
        B, L, D = x.shape
        # (B, L, 3*D) -> (B, L, 3, H, d_k) -> 3 x (B, H, L, d_k)
        qkv = self.qkv(x).view(B, L, 3, self.h, self.d_k).permute(2, 0, 3, 1, 4)
        Q, K, V = qkv[0], qkv[1], qkv[2]

        # (B, H, L, d_k) @ (B, H, d_k, L) -> (B, H, L, L)
        scores = (Q @ K.transpose(-2, -1)) / math.sqrt(self.d_k)
        if mask is not None:
            scores = scores.masked_fill(mask == 0, float("-inf"))

        weights = F.softmax(scores, dim=-1)          # (B, H, L, L)
        ctx = weights @ V                            # (B, H, L, d_k)
        ctx = ctx.transpose(1, 2).contiguous().view(B, L, D)  # (B, L, D)
        return self.out_proj(ctx)
```

여기서 $QK^T$의 크기가 $(B, H, L, L)$이기 때문에, 시퀀스 길이 $L$이 늘어나면 시간과 메모리 복잡도가 모두 **$O(L^2)$**로 커진다.

---

## 4. 문맥 임베딩 실험: 다의어 `'bank'`의 층별 변화

Word2Vec 같은 정적 임베딩은 다의어에 고정 벡터 1개만 배정하지만, Transformer는 Self-Attention 층을 통과하면서 주변 단어의 Value 정보를 섞어 문맥에 맞는 동적 표현을 만들어 낸다.

수업 실습 노트북(`word.ipynb`, `Cosine-Sim Between Bank.ipynb`)에서 사전학습 BERT(`bert-base-uncased`)에 금융 문맥 문장 4개와 지리(강둑) 문맥 문장 4개를 넣고 `'bank'` 토큰 벡터가 층마다 어떻게 바뀌는지 확인해보았다.

![다의어 'bank'의 문맥별 임베딩 PCA 시각화](../assets/bank-polysemy-pca.png)

![Transformer 층 L0~L12를 거치며 두 문맥 'bank' 간 코사인 유사도가 감소하는 그래프](../assets/bank-cosine-sim-layers.png)

- **L0 (입력 임베딩 층)**: 두 문장의 `'bank'`는 토큰 ID가 같으므로 코사인 유사도가 정확히 `1.0`이다.
- **L1 → L9**: Self-Attention을 거치며 주변 문맥 정보가 녹아들면서 두 `'bank'` 벡터가 서로 다른 방향으로 갈라지고, 코사인 유사도가 `0.40` 부근까지 떨어진다. PCA 평면에서도 금융 문맥(빨간 점)과 지리 문맥(파란 점)이 완전히 분리된 군집을 이룬다.

---

## 5. Encoder, Decoder, Masked Self-Attention

Attention은 $Q, K, V$가 어디서 오는지에 따라 두 가지로 나뉜다.
- **Self-Attention**: $Q, K, V$가 모두 같은 시퀀스에서 나온다.
- **Cross-Attention**: $Q$는 Decoder에서, $K, V$는 Encoder 출력에서 나와 입력 문맥을 참조한다.

### 5.1 Encoder 블록
```text
Multi-Head Self-Attention → Add (Residual) & LayerNorm → Position-wise FFN → Add & LayerNorm
```
- **Residual Connection ($x + \text{Sublayer}(x)$)**: 깊은 Transformer 스택에서도 기울기가 막히지 않고 흐르는 경로를 열어 준다.
- **LayerNorm**: 배치 통계 대신 개별 토큰의 특징 차원($d_{\text{model}}$)을 정규화하므로 시퀀스 길이나 배치 크기가 바뀌어도 안정적이다(원조 논문은 Sublayer 뒤에 Norm을 두는 Post-LN을 썼지만, 대형 LLM에서는 학습 안정성 때문에 Sublayer 앞에 Norm을 두는 Pre-LN이 표준이다).

### 5.2 Decoder 블록과 Masked Self-Attention
Decoder는 한 토큰씩 자동회귀(Autoregressive) 생성을 수행한다.
1. **Masked Self-Attention**: 현재 위치 이전(과거 및 현재) 토큰만 참조한다.
2. **Cross-Attention**: Encoder 출력을 참조한다(Encoder-Decoder 구조일 때; GPT 같은 Decoder-only 모델은 이 층이 없다).
3. **FFN → Linear + Softmax**: 어휘 전체에 대한 다음 토큰 확률 분포를 출력한다.

학습할 때는 정답 시퀀스 전체를 병렬로 밀어 넣기 때문에, $t$번째 토큰이 $t+1$ 이후의 미래 정답을 컨닝하지 못하도록 상삼각 영역의 Attention Score에 Softmax 직전 **$-\infty$**를 채워 가중치를 `0.00`으로 막아 둔다.

![Causal Masked Self-Attention 가중치 히트맵](../assets/masked-self-attention.png)

실습 노트북에서 출력한 히트맵을 보면 주대각선 위쪽(미래 영역)이 전부 `0.00`으로 차단되어 각 행의 확률이 과거·현재 토큰에만 분배되는 하삼각 구조를 확인할 수 있다.

---

## 6. KV Cache와 추론 단계별 특성

학습은 정답 시퀀스 전체에 마스크를 씌워 행렬 곱으로 한 번에 병렬 처리하지만, 추론(생성)은 앞 토큰이 나와야 다음 토큰을 뽑을 수 있는 순차 작업이다.

$t$번째 토큰을 생성할 때 $1 \sim (t-1)$번 과거 토큰의 Key와 Value 벡터는 바뀌지 않으므로, 매번 처음부터 다시 투영하지 않고 GPU 메모리(HBM)에 캐싱해 재사용하는 방식이 **KV Cache**다. 추론 과정은 성격이 다른 두 단계로 나뉜다.

| 단계 | 수행 작업 | 계산/메모리 특성 |
|---|---|---|
| **Prefill** | 입력 프롬프트 전체($L_{\text{prompt}}$개 토큰)를 한 번에 처리해 초기 KV Cache 구축 | 큰 행렬-행렬 곱(GEMM) 위주 → **Compute-bound** |
| **Decode** | 새 토큰 1개의 $Q, K, V$만 계산하고 기존 캐시에 $(K_t, V_t)$를 추가해 Attention 수행 | 행렬-벡터 곱(GEMV) + 매 스텝 모델 가중치와 전체 KV Cache 읽기 → **Memory-bandwidth bound** |

### KV Cache 메모리 크기 계산
레이어 수 $N_{\text{layer}}$, KV 헤드 수 $H_{\text{kv}}$, 헤드 차원 $d_k$, 시퀀스 길이 $L$, 배치 크기 $B$, 데이터 정밀도 2바이트(FP16/BF16)일 때 KV Cache가 먹는 메모리는 다음과 같다.

$$
\text{KV Cache Size (bytes)} = 2 \;(\text{K와 V}) \times N_{\text{layer}} \times H_{\text{kv}} \times d_k \times L \times B \times 2
$$

KV Cache 덕분에 중복 계산은 사라지지만, 시퀀스 길이 $L$과 동시 배치 크기 $B$가 커질수록 메모리 점유가 선형으로 늘어나 모델 가중치 자체보다 더 큰 VRAM을 차지하기도 한다. 이 메모리 병목을 푸는 **GQA, FlashAttention, vLLM PagedAttention**은 [다음 글](./llm-scaling-and-inference.md)에서 이어서 정리해보았다.

---

## 7. RNN vs LSTM/GRU vs Transformer 비교

| 항목 | RNN | LSTM / GRU | Transformer |
|---|---|---|---|
| **문맥 전달 방식** | Hidden state 순차 갱신 | 게이트 기반 메모리 조절 | 토큰 간 직접 Attention |
| **학습 병렬화** | 불가 (시퀀스 순차 의존) | 불가 | 가능 (전체 토큰 동시 행렬 연산) |
| **장거리 의존 경로 길이** | $O(L)$ | $O(L)$ (게이트로 감쇠 완화) | **$O(1)$** (임의 두 토큰 직접 연결) |
| **주요 병목** | 기울기 소실, 느린 학습 | 순차 계산, 게이트 연산 | $O(L^2)$ Attention 및 긴 문맥 KV Cache 메모리 |

---

### 관련 문서
- 이전: [RNN, LSTM/GRU, Seq2Seq, Attention](./rnn-to-attention.md)
- 다음: [LLM 아키텍처, Scaling Laws, 추론 메모리 최적화](./llm-scaling-and-inference.md)
- Transformer의 비전·생성 확장(DiT): [Diffusion 모델과 조건 제어](../04-generative-ai/diffusion-and-control.md)

[← 이전: RNN과 Attention](./rnn-to-attention.md) · [US6A 목차](../README.md) · [다음: LLM 스케일링과 추론 최적화 →](./llm-scaling-and-inference.md)
