---
title: RNN, LSTM/GRU, Seq2Seq, Attention
description: 시퀀스 입출력 유형, RNN 구조와 BPTT 기울기 소실, LSTM·GRU 게이트 수식 비교, 정적 워드 임베딩의 다의어 한계, Seq2Seq 고정 문맥 병목, Teacher Forcing·Beam Search·BLEU, Attention과 Q/K/V 관점
course: US6A
theme: 03-sequence-and-llm
order: 6
tags: [RNN, LSTM, GRU, Seq2Seq, Attention, Beam-Search, BLEU, NLP]
---

# RNN, LSTM/GRU, Seq2Seq, Attention

자연어 문장, 음성 파형, 시계열 센서 데이터는 입력 길이가 매번 다르고 원소의 순서가 의미를 뒤바꾼다(`Man bites dog`와 `Dog bites man`은 단어가 똑같지만 뜻이 정반대다). 순서가 중요한 데이터를 처리하기 위해 시퀀스 모델링은 Vanilla RNN에서 출발해 LSTM·GRU, Seq2Seq, 그리고 Attention으로 발전해 왔다. 각 단계에서 어떤 병목이 생겨 다음 구조로 넘어갔는지 흐름대로 정리해보았다.

---

## 1. 시퀀스 입출력 형태와 Vanilla RNN

시퀀스 문제의 입출력 구조는 과제에 따라 세 가지로 나뉜다.
- **One-to-Many**: 단일 입력에서 시퀀스 생성(이미지 캡셔닝)
- **Many-to-One**: 시퀀스 전체를 읽어 단일 값 출력(감정 분류, 스팸 판별)
- **Many-to-Many**: 입력 시퀀스를 다른 시퀀스로 변환(기계 번역, 문서 요약, 품사 태깅)

### 1.1 RNN의 상태 갱신과 가중치 공유
RNN은 현재 시점 입력 $x_t$와 직전 시점의 은닉 상태(Hidden State) $h_{t-1}$을 함께 받아 현재 상태 $h_t$를 갱신한다.

$$
h_t = \tanh(W_h h_{t-1} + W_x x_t + b_h), \qquad y_t = f(W_y h_t + b_y)
$$

$h_t$는 시점 $1$부터 $t$까지 읽은 정보를 압축해 유지하는 내부 메모리 역할을 한다. 모든 시간 단계에서 동일한 가중치 행렬 $W_h, W_x, W_y$를 공유하므로 문장 길이가 길어져도 파라미터 수가 늘어나지 않는다.

### 1.2 BPTT와 장기 의존성 (Long-Term Dependency) 문제
RNN을 시간축으로 펼치면(Unroll) 시퀀스 길이 $T$만큼 깊은 신경망이 된다. 학습할 때 최종 손실 $L$의 기울기를 시점 $T$에서 시점 $1$까지 거슬러 전파하는 방식이 **BPTT (Backpropagation Through Time)**다.

시점 $k$의 상태 $h_k$에 대한 기울기를 구할 때 중간 시점들의 미분이 계속 곱해진다.

$$
\frac{\partial h_T}{\partial h_k} = \prod_{t=k+1}^{T} \frac{\partial h_t}{\partial h_{t-1}} = \prod_{t=k+1}^{T} \operatorname{diag}\!\big(1 - \tanh^2(z_t)\big)\, W_h^T
$$

[깊은 MLP의 Gradient Vanishing](../02-deep-learning/training-stability-and-data.md)에서 보았던 것과 똑같은 문제가 여기서는 시간축 위에서 벌어진다.
- $W_h$의 최대 특이값이 $1$보다 작거나 $\tanh$가 포화되면 문장이 길어질수록 기울기가 $0$으로 사라져, 문장 앞부분 단어와 뒷부분 단어 사이의 장기 의존 관계를 배우지 못한다.
- 반대로 $W_h$ 특이값이 $1$보다 크면 기울기가 폭발(Exploding)한다. 폭발 쪽은 기울기 노름(Norm)을 임계값 이하로 자르는 **Gradient Clipping**으로 비교적 쉽게 막을 수 있지만, 소실 쪽은 구조 자체를 손봐야 했다.

---

## 2. 게이트 기반 순환 구조: LSTM과 GRU

### 2.1 LSTM (Long Short-Term Memory)
LSTM은 단기 작업 상태인 은닉 상태 $h_t$ 외에 장기 기억을 따로 실어 나르는 **Cell State ($c_t$)**를 두고, Sigmoid($0 \sim 1$) 게이트 세 개로 정보의 삭제·저장·출력을 조절한다.

- **Forget Gate ($f_t$)**: 직전 셀 상태 $c_{t-1}$ 중 유지할 비율을 정한다($0$이면 삭제, $1$이면 보존).
- **Input Gate ($i_t$)**: 새 정보 후보 $g_t$ 중 셀 상태에 반영할 비율을 정한다.
- **Output Gate ($o_t$)**: 현재 셀 상태 $c_t$ 중 외부 은닉 상태 $h_t$로 내보낼 비율을 정한다.

$$
\begin{aligned}
f_t &= \sigma(W_{xf} x_t + W_{hf} h_{t-1} + b_f) \\
i_t &= \sigma(W_{xi} x_t + W_{hi} h_{t-1} + b_i) \\
g_t &= \tanh(W_{xg} x_t + W_{hg} h_{t-1} + b_g) \\
c_t &= f_t \odot c_{t-1} + i_t \odot g_t \\
o_t &= \sigma(W_{xo} x_t + W_{ho} h_{t-1} + b_o) \\
h_t &= o_t \odot \tanh(c_t)
\end{aligned}
$$

여기서 중요한 지점은 $c_t$의 갱신이 행렬 곱 $W_h$가 아니라 **요소별 곱셈과 덧셈**으로 이루어진다는 것이다. Forget Gate $f_t$가 $1$에 가깝게 열려 있으면 역전파 기울기가 큰 감쇠 없이 먼 과거 시점까지 흘러 들어간다(ResNet의 Residual Connection과 같은 원리다). 대신 게이트 4개 분량의 가중치 행렬이 들어가므로 연산량과 파라미터 수가 Vanilla RNN의 약 4배로 늘어난다.

### 2.2 GRU (Gated Recurrent Unit)
GRU는 LSTM이 다소 무겁다는 점에서 별도의 Cell State를 없애고 $h_t$ 하나로 합쳤으며, 게이트도 두 개로 줄였다.

- **Reset Gate ($r_t$)**: 새 후보 상태 $\tilde{h}_t$를 만들 때 과거 은닉 상태 $h_{t-1}$을 얼마나 무시할지 정한다.
- **Update Gate ($z_t$)**: LSTM의 Forget Gate와 Input Gate 역할을 하나로 합쳐, 과거 유지 비율 $(1 - z_t)$와 새 후보 반영 비율 $z_t$를 동시에 조절한다.

$$
\begin{aligned}
r_t &= \sigma(W_r [h_{t-1}, x_t]) \\
z_t &= \sigma(W_z [h_{t-1}, x_t]) \\
\tilde{h}_t &= \tanh(W [r_t \odot h_{t-1}, x_t]) \\
h_t &= (1 - z_t) \odot h_{t-1} + z_t \odot \tilde{h}_t
\end{aligned}
$$

LSTM보다 파라미터 수와 메모리 사용량이 적어 학습이 빠르며, 데이터 규모가 작거나 짧은~중간 길이 시퀀스에서는 LSTM 못지않은 성능을 낸다.

---

## 3. 정적 워드 임베딩의 한계

신경망은 문자열을 그대로 입력받지 못하므로 토큰을 저차원 실수 벡터로 바꾸는 **Word Embedding**을 거친다. Word2Vec, GloVe, FastText는 비슷한 문맥에 등장하는 단어들이 벡터 공간에서 가깝게 놓이도록 학습한다.

하지만 이런 정적 임베딩(Static Embedding)은 **어휘당 고정된 벡터 1개**만 배정한다.
- `"I went to the bank to deposit money."` (금융 기관)
- `"We sat on the river bank."` (강둑)

두 문장의 `bank`가 완전히 같은 벡터를 쓰게 되므로 문맥에 따라 달라지는 다의어를 구분할 수 없다. 문맥에 맞춰 토큰 표현이 동적으로 갈라지는 구조는 [Transformer의 Self-Attention](./transformer-architecture.md)에서 본격적으로 구현된다.

---

## 4. Seq2Seq: Encoder-Decoder 구조와 생성 전략

번역이나 요약처럼 입력 시퀀스 길이 $n$과 출력 시퀀스 길이 $m$이 서로 다른 문제에는 두 개의 RNN(또는 LSTM)을 직렬로 붙인 **Encoder-Decoder (Seq2Seq)** 구조를 쓴다.

- **Encoder**: 입력 $x_1, \dots, x_n$을 순서대로 읽어 마지막 은닉 상태 $h_n$을 만든다.
- **Decoder**: $s_0 = h_n$을 초기 상태로 받아 `<SOS>` 토큰에서 시작해 `<EOS>` 토큰이 나올 때까지 한 단어씩 출력 $y_1, \dots, y_m$을 생성한다.

### 4.1 Teacher Forcing과 Exposure Bias
학습 초반에는 디코더가 엉뚱한 단어 $\hat{y}_1$을 내뱉기 마련인데, 그 오답을 그대로 다음 시점 입력으로 넣으면 뒤이은 예측이 줄줄이 무너진다. **Teacher Forcing**은 학습 시 디코더의 이전 예측 대신 **실제 정답 토큰 $y_{t-1}$**을 다음 입력으로 넣어 수렴 속도와 안정성을 끌어올린다.

다만 추론할 때는 정답이 없으므로 디코더가 자기가 방금 뽑은 예측 $\hat{y}_{t-1}$을 다시 입력해야 한다. 이 학습-추론 간 입력 분포 차이를 **Training-Inference Gap (Exposure Bias)**이라 부르며, 추론 도중 학습 때 본 적 없는 잘못된 접두사(Prefix)가 나오면 스스로 수습하지 못하고 품질이 급락할 수 있다([진자 World Model의 다단계 롤아웃 학습](../07-labs-and-case-studies/pendulum-world-model-control.md)에서 1-step 학습이 장기 예측에 무너지는 이유와 정확히 같은 구조다).

### 4.2 디코딩 탐색: Greedy Search vs Beam Search
- **Greedy Search**: 매 시점 확률이 가장 높은 토큰 1개만 고른다. 단순하고 빠르지만, 당장 확률이 높은 단어를 고른 탓에 전체 문장 확률이 낮아지는 국소 실수를 되돌릴 수 없다.
- **Beam Search**: 매 시점 누적 로그 확률이 높은 상위 $K$개(Beam Width)의 부분 시퀀스를 유지하고 각 후보에서 다음 토큰을 확장한다. 전체적으로 더 자연스러운 문장을 찾을 가능성이 높지만 메모리와 추론 연산이 $K$배로 늘어난다.

### 4.3 생성 품질 평가: BLEU
번역에는 정답 문장이 여럿 있을 수 있어 단순 일치율 대신 참조 문장과의 **n-gram 정밀도(Precision) 중첩**을 재는 **BLEU**를 쓴다.

$$
\text{BLEU} = BP \cdot \exp\left(\sum_{n=1}^{N} w_n \log p_n\right), \qquad
BP = \begin{cases} 1 & (c > r) \\ e^{1 - r/c} & (c \le r) \end{cases}
$$

- $p_n$: unigram, bigram, trigram, 4-gram 정밀도(참조 문장에 등장하는 최대 횟수로 상한을 두는 Clipped Precision 사용)
- $BP$ (Brevity Penalty): 생성 길이 $c$가 참조 길이 $r$보다 지나치게 짧으면 점수를 깎아, 짧은 단어 몇 개만 내뱉고 정밀도를 부풀리는 꼼수를 막는다.
- 표면적인 어휘 겹침만 세기 때문에, 동의어를 쓴 매끄러운 번역이 낮은 점수를 받거나 어순이 어색한 문장이 높은 점수를 받는 한계가 있다.

### 4.4 Fixed-Context Bottleneck
Vanilla Seq2Seq의 가장 큰 제약은 입력 문장이 5단어든 200단어든 인코더의 마지막 **고정 길이 벡터 $h_n$ (Context Vector)** 하나에 모든 정보를 욱여넣어야 한다는 점이다. 문장이 길어질수록 앞쪽 단어의 정보가 순차 갱신 과정에서 희석되고, 디코더는 생성 도중 인코더의 개별 원문 상태를 다시 들여다볼 수 없어 번역 품질이 급격히 떨어진다.

---

## 5. Attention 메커니즘과 Q/K/V 관점

Attention은 고정 문맥 벡터 $h_n$ 하나에 매달리는 대신, 디코더가 출력 시점 $i$마다 인코더의 모든 은닉 상태 $h_1, \dots, h_n$을 다시 조회해 **현재 출력에 필요한 동적 문맥 벡터 $c_i$**를 매번 새로 조합한다.

### 5.1 계산 절차
디코더의 직전 은닉 상태를 $s_{i-1}$, 인코더의 각 위치 은닉 상태를 $h_j$라 두면 세 단계로 계산된다.

1. **Alignment Score ($e_{ij}$)**: 현재 디코더 상태와 원문 $j$번째 위치의 관련도를 계산한다(내적 $s_{i-1}^T h_j$, 쌍선형 $s_{i-1}^T W h_j$, 또는 Bahdanau 가산형 $v^T \tanh(W_s s_{i-1} + W_h h_j)$).
2. **Attention Weight ($\alpha_{ij}$)**: Softmax로 합이 $1$인 확률 분포로 정규화한다.
   $$
   \alpha_{ij} = \frac{\exp(e_{ij})}{\sum_{k=1}^{n} \exp(e_{ik})}
   $$
3. **동적 문맥 벡터 ($c_i$)**: 가중합으로 현재 시점의 요약을 만든다.
   $$
   c_i = \sum_{j=1}^{n} \alpha_{ij} h_j
   $$

인코더의 모든 위치 $1 \sim n$을 다 보는 방식을 **Global Attention**, 정렬 중심 위치 $p_i$ 주변의 일정 윈도우만 보는 방식을 **Local Attention**이라 한다.

### 5.2 Query, Key, Value 프레임워크
이 연산은 정보 검색의 세 요소로 일반화해서 보면 훨씬 이해하기 쉽다.
- **Query ($Q$)**: 현재 찾으려는 정보의 기준(디코더의 현재 상태 $s_{i-1}$)
- **Key ($K$)**: 각 입력 위치가 어떤 내용을 담고 있는지 비교하는 색인(인코더 상태 $h_j$)
- **Value ($V$)**: 유사도 가중치 $\alpha_{ij}$에 따라 실제로 꺼내 와 가중합할 내용(인코더 상태 $h_j$)

Query와 Key의 유사도를 Softmax로 정규화한 뒤 Value를 가중합하는 이 구조가, 아예 순환(Recurrence)을 덜어내고 전체 토큰을 병렬 처리하는 [Transformer](./transformer-architecture.md)로 이어진다.

---

### 관련 문서
- 기울기 소실 비교: [Gradient Vanishing, 학습 안정화, Data Augmentation](../02-deep-learning/training-stability-and-data.md)
- 다음: [Transformer 구조와 KV Cache](./transformer-architecture.md)
- Exposure Bias의 제어 도메인 사례: [진자 World Model 설계 (ASN5)](../07-labs-and-case-studies/pendulum-world-model-control.md)

[← 이전: CNN·전이학습·SSL](../02-deep-learning/cnn-transfer-and-ssl.md) · [US6A 목차](../README.md) · [다음: Transformer와 KV Cache →](./transformer-architecture.md)
