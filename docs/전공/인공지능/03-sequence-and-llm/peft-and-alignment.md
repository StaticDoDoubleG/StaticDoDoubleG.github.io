---
title: LLM 미세조정(PEFT), Alignment, RAG
description: Full Fine-Tuning VRAM 계산, PEFT(Adapter, LoRA 수식과 PyTorch 구현, QLoRA와 NF4 분위수 양자화), Alignment 3H 목표, Few-shot·CoT Prompting, SFT·RLHF(PPO)·DPO·GRPO 비교, RAG와 Semantic Vector Search
course: US6A
theme: 03-sequence-and-llm
order: 9
tags: [PEFT, LoRA, QLoRA, NF4, Alignment, RLHF, PPO, DPO, GRPO, RAG]
---

# LLM 미세조정(PEFT), Alignment, RAG

사전학습을 마친 Base LLM은 인터넷 텍스트의 패턴을 이어 쓰는 능력은 뛰어나지만, 곧장 특정 도메인 업무에 투입하거나 안전한 대화형 비서로 쓰기는 어렵다. 제한된 VRAM으로 모델을 도메인에 맞추는 **PEFT**, 사용자 의도와 안전 기준에 행동을 맞추는 **Alignment**, 그리고 외부 문서를 근거로 연결하는 **RAG** 세 축을 순서대로 정리해보았다.

---

## 1. Full Fine-Tuning 메모리 비용과 PEFT

대형 LLM의 모든 파라미터를 갱신하는 Full Fine-Tuning은 추론보다 훨씬 많은 VRAM을 요구한다. Mixed-Precision(FP16/BF16)과 Adam 옵티마이저를 쓸 때 파라미터 1개당 필요한 메모리를 계산해보았다.

| 항목 | 정밀도 | 파라미터당 바이트 |
|---|---|---:|
| 모델 가중치 (Forward/Backward용) | FP16/BF16 | 2 bytes |
| 기울기 (Gradients) | FP16/BF16 | 2 bytes |
| FP32 마스터 가중치 + Adam 1·2차 모멘트 ($m, v$) | FP32 × 3 | 12 bytes |
| **합계 (활성화 메모리 제외)** | — | **~16 bytes/param** |

70B(700억) 파라미터 모델은 FP16으로 불러오는 데만 `140 GB`가 들고, Full Fine-Tuning을 돌리려면 **800 GB ~ 1.1 TB 이상의 VRAM**이 필요하다. 거기에 작업마다 140 GB짜리 체크포인트를 따로 보관해야 하니 개인이나 소규모 팀에서는 엄두를 내기 어렵다.

**PEFT (Parameter-Efficient Fine-Tuning)**는 사전학습 원본 가중치를 Freeze하고 전체의 1% 미만인 소수 파라미터만 새로 학습한다. 기울기와 옵티마이저 상태가 차지하는 VRAM과 작업별 저장 용량이 확 줄어들고, 원본 가중치를 건드리지 않으므로 소량 데이터 학습 시 기존 범용 지식이 무너지는 **Catastrophic Forgetting**도 피할 수 있다.

### 1.1 Adapter Module
사전학습 Transformer의 Attention과 FFN 뒤에 `Down-Project → Nonlinearity → Up-Project` 구조의 작은 병목 어댑터를 끼워 넣고 어댑터 가중치만 갱신한다. 작업에 따라 어댑터만 갈아 끼울 수 있지만, 추론할 때도 추가 레이어를 통과해야 하므로 **Inference Latency가 늘어나고** 여러 어댑터를 동시에 합치기도 번거롭다.

### 1.2 LoRA (Low-Rank Adaptation)
미세조정할 때 생기는 가중치 변화량 $\Delta W$의 내재적 랭크(Intrinsic Rank)가 실제로는 매우 낮아 작은 부분 공간으로 충분히 표현할 수 있다는 가설(Low-Rank Hypothesis)에 기반한다.

원본 가중치 $W \in \mathbb{R}^{d \times k}$는 고정하고, 변화량 $\Delta W$를 두 저랭크 행렬 $B \in \mathbb{R}^{d \times r}$와 $A \in \mathbb{R}^{r \times k}$ ($r \ll d, k$)의 곱으로 분해한다.

$$
W' = W + \Delta W = W + \frac{\alpha}{r}\, B A, \qquad h = Wx + \frac{\alpha}{r}\, B(Ax)
$$

- **초기화**: $A \sim \mathcal{N}(0, \sigma^2)$, $B = 0$으로 두어 학습 첫 스텝에서 $\Delta W = BA = 0$이 되도록 맞춘다(원본 모델 출력에서 그대로 출발하는 셈이다).
- **파라미터 절감**: $d = k = 4096$, $r = 8$이면 원래 행렬은 약 $1,677$만 개 파라미터지만 $A$와 $B$를 합쳐도 $2 \times 4096 \times 8 = 65,536$개(약 0.39%)뿐이다.
- **Zero Inference Latency**: 학습이 끝나면 $W_{\text{merged}} = W + \frac{\alpha}{r} BA$로 미리 합쳐 표준 선형 층 하나로 배포할 수 있으므로 추론 시 지연시간과 모델 크기 증가가 전혀 없다.

PyTorch로 기본적인 `LoRALinear` 모듈을 적어보면 다음과 같다.

```python
import torch
import torch.nn as nn

class LoRALinear(nn.Module):
    def __init__(self, base_layer: nn.Linear, r: int = 8, alpha: float = 16.0):
        super().__init__()
        self.base = base_layer
        self.base.weight.requires_grad_(False)
        if self.base.bias is not None:
            self.base.bias.requires_grad_(False)

        in_f, out_f = base_layer.in_features, base_layer.out_features
        self.A = nn.Parameter(torch.randn(r, in_f) * 0.01)
        self.B = nn.Parameter(torch.zeros(out_f, r))
        self.scale = alpha / r

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.base(x) + (x @ self.A.T @ self.B.T) * self.scale

    @torch.no_grad()
    def merge_weights(self) -> nn.Linear:
        self.base.weight += (self.B @ self.A) * self.scale
        return self.base
```

### 1.3 QLoRA와 NF4 (4-bit NormalFloat)
LoRA로 옵티마이저 메모리는 크게 줄였지만, 16비트 베이스 모델 자체를 GPU에 올리는 VRAM 부담은 여전히 남는다. **QLoRA**는 베이스 모델 가중치를 **4비트 정밀도로 양자화해 고정**하고, 그 위에서 **16비트 LoRA 어댑터만 학습**한다. 학습 중 일시적으로 튀는 옵티마이저 메모리 스파이크는 CPU RAM으로 자동 넘기는 **Paged Optimizers**로 받아낸다.

여기서 쓰이는 전용 데이터 타입이 **NF4 (4-bit NormalFloat)**다.
- 사전학습 LLM의 가중치는 균등 분포가 아니라 $0$ 중심의 정규분포(가우시안)를 따른다.
- 일반 4비트 정수(**Int4**)는 구간을 똑같이 16등분하므로 값이 거의 없는 양 끝 구간에 비트를 낭비하고 정작 가중치가 몰려 있는 $0$ 부근에서 오차가 커진다.
- **NF4**는 블록 단위로 `absmax` 상수를 나누어 가중치를 $[-1, 1]$로 정규화한 뒤, 표준 정규분포 $\mathcal{N}(0, 1)$의 **분위수(Quantile)**에 맞춰 16개($2^4$) 이산 레벨을 배치해 밀도가 높은 구간을 더 촘촘하게 표현한다.

| 양자화 방식 | 레벨 간격 | 적합한 데이터 분포 | 4비트 정확도 특성 |
|---|---|---|---|
| **Int4** | 균등 간격 (Uniform) | 균등 분포 | 오차 큼 |
| **FP4** | 지수 간격 (Exponential) | 일반 부동소수점 | 중간 오차 |
| **NF4 (QLoRA)** | 밀도 기반 (Gaussian Quantile) | 사전학습 신경망 가중치 | FP16에 근접한 성능 |

---

## 2. Alignment의 필요성과 프롬프트 엔지니어링

인터넷 텍스트로 다음 토큰 예측만 배운 Base Model은 문맥을 그럴듯하게 이어 쓰는 모방기에 가깝다. 예를 들어 `"차 문을 여는 불법적인 방법"`을 물으면 어딘가 포럼이나 소설에 적힌 내용을 흉내 내 구체적 절차를 그대로 출력할 수 있다.

**Alignment**는 모델을 **Trustworthy AI** 기준에 맞추는 과정으로, 보통 세 가지 목표(3H)와 신뢰성 축(신뢰성, 안전성, 공정성, 오남용 저항성, 설명 가능성, 사회 규범, 강건성)을 기준으로 삼는다.
- **Helpfulness**: 사용자 지시를 정확하게 따름
- **Honesty**: 환각을 줄이고 모르는 것은 모른다고 인정함
- **Harmlessness**: 유해·편향·위험 요청을 거절하고 이유를 안내함(단순 규칙 기반 필터링만으로는 온갖 우회 표현을 다 막기 어렵다)

### 가중치를 건드리지 않는 제어: Prompting
- **Zero-Shot Prompting**: 예시 없이 지시문만으로 작업을 수행한다.
- **Few-Shot Prompting**: 프롬프트 안에 소수의 `(입력, 출력)` 예시를 넣어 **In-Context Learning**으로 출력 형식과 패턴을 유도한다.
- **Chain-of-Thought (CoT) Prompting**: 최종 답을 바로 뱉게 하지 않고 중간 추론 과정을 토큰으로 펼쳐 적게 유도한다. 복잡한 산술이나 다단계 논리 문제에서 중간 계산 상태를 컨텍스트에 기록하는 효과가 있어 정확도가 눈에 띄게 올라간다.

---

## 3. 사후 학습(Post-Training): SFT, RLHF(PPO), DPO, GRPO

### 3.1 SFT (Supervised Fine-Tuning)
사람이 작성·검수한 고품질 `(Prompt, Response)` 쌍으로 표준 Cross-Entropy 손실을 학습한다. 잘 정제된 소량 데이터(예: 1,000건 수준)만으로도 대화형 비서의 어조와 형식을 빠르게 잡을 수 있다. 다만 SFT는 좋은 예시(Positive Example) 하나를 따라 할 뿐, *"답변 A가 답변 B보다 더 간결하고 정확하다"*는 상대적 선호 비교 신호는 학습하지 못한다.

### 3.2 RLHF (Reinforcement Learning from Human Feedback, PPO)
인간의 선호 비교를 반영하는 3단계 표준 파이프라인이다.
1. **SFT**: 지도 미세조정된 모델에서 출발한다.
2. **Reward Model (RM) 학습**: 같은 프롬프트에 대한 여러 모델 응답을 인간 평가자가 순위 매겨($y_w \succ y_l$, win vs lose), 어떤 응답을 사람이 선호하는지 스칼라 점수로 예측하는 별도의 보상 모델을 학습한다.
3. **RL 최적화 (PPO)**: 정책 모델(Policy)이 생성한 응답에 보상 모델 점수를 매기고, 초기 SFT 모델(Reference)에서 너무 멀어지지 않도록 KL 페널티를 두며 점수를 높인다.

다만 PPO 학습 중에는 GPU 메모리에 **4개 모델(Policy, Reference, Reward, Value/Critic)**을 동시에 올려야 해서 VRAM 부담이 매우 크고, 하이퍼파라미터에 민감해 학습이 쉽게 흔들린다.

### 3.3 DPO (Direct Preference Optimization)
PPO의 보상 모델과 강화학습 루프를 아예 제거하고(RL-free), 선호 데이터 $(y_w, y_l)$만으로 정책 모델을 직접 최적화할 수 있음을 수학적으로 풀어낸 방식이다.

$$
L_{\text{DPO}}(\pi_\theta; \pi_{\text{ref}})
= -\mathbb{E}_{(x, y_w, y_l)} \left[
\log \sigma \left(
\beta \log \frac{\pi_\theta(y_w \mid x)}{\pi_{\text{ref}}(y_w \mid x)}
- \beta \log \frac{\pi_\theta(y_l \mid x)}{\pi_{\text{ref}}(y_l \mid x)}
\right)
\right]
$$

선호도 문제를 이진 분류 손실 형태로 바꿔 Reference 모델($\pi_{\text{ref}}$) 대비 선호 답변($y_w$)의 상대 확률은 높이고 비선호 답변($y_l$)의 확률은 낮춘다. 메모리에 **Policy와 Reference 2개 모델**만 올라가므로 VRAM 부담이 확 줄고 수렴도 안정적이어서 오픈소스 모델 대부분에서 널리 쓰이고 있다.

### 3.4 GRPO (Group Relative Policy Optimization)
DeepSeek에서 대형 추론 모델 학습에 적용한 효율적 강화학습(RL) 방식이다. PPO에서 **Value(Critic) 모델을 빼 버려** 메모리를 대폭 아낀다.
1. 한 질문 $x$에 대해 정책 모델이 $G$개의 서로 다른 후보 응답 그룹 $\{o_1, \dots, o_G\}$을 생성한다.
2. 각 응답에 보상 $r_i$(수학 정답 검증, 코드 테스트 통과 같은 규칙 기반 보상 등)를 매긴다.
3. 별도 Critic 네트워크로 기댓값을 추정하는 대신, **그룹 내 평균과 표준편차로 정규화한 상대 점수**를 Advantage로 사용한다.
   $$
   A_i = \frac{r_i - \operatorname{mean}(\{r_1, \dots, r_G\})}{\operatorname{std}(\{r_1, \dots, r_G\})}
   $$
4. 그룹 평균보다 점수가 높은 추론 경로는 강화하고 낮은 경로는 억제한다.

세 가지 사후 학습 방식을 표로 비교해보았다.

| 항목 | PPO (Classic RLHF) | DPO (Direct Preference) | GRPO (Group Relative) |
|---|---|---|---|
| **방법론** | 강화학습 (RL) | 직접 최적화 (RL-free) | 효율적 강화학습 (RL) |
| **VRAM 소모** | 매우 높음 (4개 모델) | 보통 (2개 모델) | 낮음 (Critic/Value 제거) |
| **보상 메커니즘** | 별도 Reward Model(RM) | 손실 함수에 암묵적 내장 | 그룹 내 상대 점수 (규칙 기반 주로 활용) |
| **학습 안정성** | 낮음 (튜닝 민감) | 높음 (단순·안정) | 높음 (그룹 내 표준화) |
| **특징** | 이론적으로 일반적인 RL | 구현 간결, 오픈소스 표준 | 대형 추론 모델의 막대한 메모리 절감 |

---

## 4. RAG (Retrieval-Augmented Generation)와 Semantic Search

LLM 파라미터 안에 들어 있는 지식은 학습 시점에 멈춰 있어 최신 사건이나 비공개 내부 문서를 알지 못한다. 모르는 질문을 받았을 때 다음 토큰 확률을 채우려고 사실이 아닌 내용을 그럴듯하게 지어내는 현상이 **Hallucination**이다.

**RAG**는 모델의 내부 기억만 쓰는 Closed-book 대신 외부 데이터베이스에서 근거를 찾아 프롬프트에 붙여 넣는 Open-book 구조다.

1. **인덱싱과 Semantic Search**: 문서를 청크(Chunk) 단위로 나누고 Dense Embedding 모델(예: OpenAI `text-embedding-3`, Cohere, 오픈소스 `BGE-m3`)로 고차원 벡터(예: 1536D)로 변환해 Vector Database에 저장한다. 단순 키워드 매칭은 과일 `"Apple"`과 기업 `"Apple"`을 구분하지 못하지만, 임베딩 공간의 코사인 유사도 검색은 문맥적 의미가 가까운 문서를 찾아낸다.
2. **Retrieve**: 사용자 질의를 같은 임베딩 모델로 벡터화해 Vector DB에서 상위 관련 청크를 검색한다.
3. **Augment & Generate**: 검색된 근거 문서를 프롬프트 컨텍스트에 삽입해 LLM이 해당 근거를 바탕으로 출처와 함께 답변을 생성한다.

모델을 매번 재학습하지 않고도 최신 지식을 반영할 수 있어 실무에서 기본 패턴으로 자리 잡았다. 다만 검색된 문서와 모델 내부 기억이 충돌하는 Knowledge Conflict 문제나, VLM에서 텍스트 RAG가 잘 먹히지 않는 이유는 [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)에서 따로 정리해보았다.

---

### 관련 문서
- 이전: [LLM 아키텍처, Scaling Laws, 추론 메모리 최적화](./llm-scaling-and-inference.md)
- 다음 테마: [생성 모델 기초: 확률 분포 근사, KL Divergence, VAE, GAN](../04-generative-ai/vae-and-gan.md)
- RLHF의 Sycophancy 부작용과 RAG 지식 충돌: [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)

[← 이전: LLM 스케일링과 추론 최적화](./llm-scaling-and-inference.md) · [US6A 목차](../README.md) · [다음: KL Divergence, VAE, GAN →](../04-generative-ai/vae-and-gan.md)
