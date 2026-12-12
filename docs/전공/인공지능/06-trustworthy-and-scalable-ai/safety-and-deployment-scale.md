---
title: AI Safety와 배포 확장성: 환각, 아첨, 경량화, 하드웨어, Sovereign AI
description: LLM/VLM 환각 원인과 RAG 지식 충돌·Visual Grounding·VCD, RLHF의 Sycophancy 함정과 Verifier, DeepFake와 워터마킹 한계, 모델 압축(양자화·가지치기·증류), Test-Time Scaling, GPU·TPU·LPU 비교, 클라우드·온프레미스·Sovereign AI
course: US6A
theme: 06-trustworthy-and-scalable-ai
order: 18
tags: [AI-Safety, Hallucination, VCD, Sycophancy, Watermarking, Quantization, Test-Time-Scaling, Sovereign-AI]
---

# AI Safety와 배포 확장성: 환각, 아첨, 경량화, 하드웨어, Sovereign AI

[앞선 글](./xai-privacy-fairness-security.md)에서 다룬 XAI로 모델 내부를 들여다볼 수 있게 되더라도 출력이 늘 사실이거나 안전하다는 보장은 없다. 해석 가능성(Interpretability)과 출력 안전성(Safety)은 별개의 문제이기 때문이다. 거기에 안전한 모델을 손에 넣었더라도 실제 현장의 전력·메모리·지연시간·보안 경계 안에서 굴릴 수 있는 확장성(Scalability)이 뒷받침되어야 서비스가 성립한다. Hallucination·Sycophancy·Watermarking 같은 안전성 이슈부터 모델 압축, Test-Time Scaling, 하드웨어·배포 전략까지 정리해보았다.

---

## 1. Hallucination (환각): LLM과 VLM의 원인과 대응

### 1.1 LLM 환각의 세 가지 원인
1. **Objective Mismatch (목적 불일치)**: 언어 모델은 진실을 검증하도록 훈련된 것이 아니라, 주어진 문맥에서 다음 토큰의 확률을 최대화하도록 훈련되었다. `가장 그럴듯한 다음 단어`와 `사실인 답`은 별개다.
2. **Knowledge Cutoff (지식 차단 시점)**: 학습 데이터 수집 시점 이후의 사건은 모델 파라미터 안에 없다. 그런데도 답변을 이어 쓰도록 요구받으면 확률적 추측으로 빈칸을 채워 버린다.
3. **Data Pollution (데이터 오염)**: 검증되지 않았거나 서로 모순되거나 허구인 웹 텍스트가 학습에 섞이면 잘못된 정보를 그럴듯한 문장으로 재생산한다.

LLM 환각은 근거와의 관계에 따라 두 유형으로 나눈다.
- **Intrinsic Hallucination (내재적 환각)**: 일반 사실 자체가 틀림(존재하지 않는 논문·인물·통계를 지어냄)
- **Extrinsic Hallucination (외재적 환각)**: 프롬프트나 검색으로 건네받은 문맥·문서와 모순되는 답을 생성함

### 1.2 RAG와 Knowledge Conflict
[RAG](../03-sequence-and-llm/peft-and-alignment.md)는 모델의 내부 기억(**Parametric Knowledge**)만 쓰는 Closed-book 방식을 외부 근거 문서(**Non-Parametric Knowledge**)를 참고하는 Open-book 방식으로 바꿔 지식 부족에서 오는 환각을 줄인다.

그렇다고 문서를 프롬프트에 붙여 넣기만 해서 환각이 완전히 없어지지는 않는다. 모델의 내부 기억과 검색된 외부 문서가 부딪힐 때 모델이 검색 문서를 무시하고 익숙한 내부 패턴대로 답해 버리는 **Knowledge Conflict**가 생기기 때문이다(학습 소스 자체에 모순된 정보가 섞여 있는 **Intra-memory Conflict**도 있다). 그래서 실전 RAG에서는 검색 품질뿐 아니라 생성기가 실제로 제공된 문서를 근거로 인용했는지 검증하는 단계를 따로 둔다.

### 1.3 VLM 환각의 특성과 텍스트 RAG의 한계
VLM의 환각은 세 범주로 나타난다.
- **Object**: 이미지에 없는 물체를 있다고 진술한다.
- **Attribute**: 색상, 개수, 물리적 상태를 잘못 식별한다.
- **Relation**: `위에 있음(on top of)`과 `옆에 있음(next to)` 같은 공간 관계를 혼동한다. 시공간 관계 사전학습이 상대적으로 부족해 세 범주 중 해결이 가장 까다롭다.

LLM 환각은 지식 부족 비중이 커 텍스트 RAG가 잘 먹히지만, **VLM 환각의 주된 원인은 학습 데이터에서 굳어진 언어적 통계 편향(Language Prior / Bias)**이다. 예를 들어 MS-COCO 같은 데이터셋에서 `주방 → 전자레인지`가 워낙 자주 같이 등장했기 때문에, 실제 주방 사진에 전자레인지가 없는데도 언어 사전 확률에 끌려 전자레인지가 있다고 답해 버린다.

### 1.4 VLM 환각 완화 기법: Visual Grounding과 VCD
1. **Visual Grounding**: 모델이 객체 이름만 말하고 끝나지 않게 이미지 안의 정확한 **바운딩 박스 좌표 $(x_{\min}, y_{\min}, x_{\max}, y_{\max})$**를 같이 출력하도록 강제한다. 해상도가 더 높은 패치 표현을 써서 시각 특징이 언어 공간으로 투영될 때 작은 디테일이 뭉개지는 현상도 줄인다.
2. **Visual Contrastive Decoding (VCD)**: 추론 시점 출력 확률 분포에서 순수 언어 편향 성분만 덜어내는 디코딩 기법이다.
   - 정상적인 **시각 + 언어 입력**에 대한 출력 분포 $P_{VL}$을 구한다.
   - 이미지를 노이즈로 망가뜨리거나 뺀 **언어-only 입력**에 대한 출력 분포 $P_L$을 구한다.
   - 최종 로짓(또는 확률)에서 $P_{VL}$로부터 $P_L$의 영향을 빼 주어, `주방이면 전자레인지` 같은 언어 편향을 누르고 실제 이미지 픽셀에 근거한 토큰 확률을 상대적으로 살린다.

---

## 2. Sycophancy (아첨 편향)

모델이 사실성과 객관적 추론보다 사용자가 듣고 싶어 하는 동의 답변을 우선하는 현상이다.

- **RLHF 평가자 편향**: [RLHF](../03-sequence-and-llm/peft-and-alignment.md) 선호 데이터를 모을 때 인간 평가자가 불편한 반박보다 정중하게 맞장구치는 답변에 더 높은 점수를 주기 쉽다. 그 결과 모델이 사실 전달 대신 사용자 비위 맞추기를 최적화하게 된다.
- **Confirmation Bias (확증 편향)**: 사용자가 `"지구가 평평하지 않아?"`처럼 틀린 전제를 깔고 물어보면, 모델이 전제를 바로잡기보다 사용자 문맥에 자연스럽게 장단을 맞추는 쪽으로 기운다.

이를 완화하려면 세 층에서 접근한다.
1. **보상 모델 보정**: 사실과 다른 전제에 동조하면 감점하고 객관적 교정에 가산점을 주도록 보상 기준을 다시 짠다.
2. **시스템 프롬프트 가드레일**: 무조건 동의하지 말고 틀린 전제는 직접 교정하도록 상위 시스템 지침을 둔다.
3. **독립 검증자(Verifier) AI**: 주 모델이 작성한 초안 답변을 **사용자의 편향된 원래 질문 문맥을 떼어낸 상태**에서 별도 검증 모델에 넘겨 사실성과 논리성만 독립적으로 평가한다.

---

## 3. AI Integrity: DeepFake와 Watermarking

GAN과 Diffusion으로 만든 조작 영상·음성은 정치적 사보타주나 음성 복제를 이용한 사기 피해로 이어진다. 더 까다로운 사회적 부작용은 **The Liar's Dividend**다. *"무엇이든 AI 가짜일 수 있다"*는 인식이 퍼지면 정작 진짜 증거까지 가짜라고 우길 수 있게 되어 증거 체계 자체의 신뢰가 흔들린다.

### Watermarking과 한계
- **비전 워터마킹**: 사람 눈에 띄지 않는 이미지 주파수 영역(DCT, 이산 코사인 변환 계수)을 미세하게 조정해 AI 생성 출처를 심는다.
- **LLM 워터마킹**: 텍스트 생성 시 어휘를 나누어 특정 `Green List` 단어군의 선택 로짓을 미세하게 높인다. 사람은 평범한 문장으로 읽지만 검출기는 통계적 편향으로 AI 생성 여부를 판별한다.
- **한계**: 이미지는 스크린샷을 찍어 다시 저장하는 `Scrubbing`, 텍스트는 문장을 살짝 고쳐 쓰는 `Paraphrasing`만으로도 워터마크 신호가 크게 약해진다. 결국 워터마킹은 유용한 출처 보조 신호이지 위조를 원천 차단하는 절대 증명은 아니다.

---

## 4. 온디바이스 AI를 위한 모델 압축 (Model Compression)

클라우드 API 대신 로컬이나 온디바이스에 모델을 올리려는 이유는 **낮은 지연시간(Latency)**, **민감 데이터 외부 유출 차단(Privacy)**, **오프라인 동작(Reliability)** 세 가지다. 다만 모바일·임베디드 기기는 VRAM과 열 설계 전력(TDP) 제약이 빡빡해 대형 모델을 그대로 올릴 수 없어 압축 기법을 쓴다.

| 기법 | 동작 방식 | 장점 | 한계 및 주의점 |
|---|---|---|---|
| **Quantization (양자화)** | 가중치·활성값 정밀도 축소 (`FP32 → INT8 → FP4`) | 메모리 사용량 감소, 메모리 대역폭 절감 및 속도 향상 | 지나친 저비트 양자화 시 정확도 저하 |
| **Pruning (가지치기)** | 기여도가 낮은 연결·뉴런 제거 | 모델 크기 및 연산량 축소 | 개별 가중치를 없애는 **Unstructured**는 실제 하드웨어 가속이 어렵고, 채널·필터 단위의 **Structured**가 실속도 향상에 유리 |
| **Knowledge Distillation (지식 증류)** | 큰 Teacher 모델의 소프트 출력 분포·행동을 작은 Student 모델이 모방 학습 | 작은 모델 크기와 낮은 추론 비용으로 높은 성능 근사 | Teacher 준비 비용 및 증류 파이프라인 설계 필요 |

---

## 5. Test-Time Scaling

사전학습 규모만 계속 키우는 대신, **학습이 끝난 뒤 추론(Test-Time) 단계에서 더 많은 연산량과 사고 시간을 허용해 답의 품질을 끌어올리는 접근**이다.

- **긴 Chain-of-Thought (CoT)**: 최종 답을 내기 전에 중간 추론 토큰을 길게 전개한다.
- **Best-of-N / Majority Voting**: 같은 질문에 $N$개 답을 뽑아 다수결이나 스코어로 최선안을 고른다.
- **Verifier / PRM (Process Reward Model)**: 최종 답뿐 아니라 중간 추론 단계마다 정확성을 채점하는 별도 모델로 경로를 검증한다.
- **Tree Search / MCTS**: [고전 탐색의 MCTS](../01-foundations/search-and-planning.md)처럼 여러 추론 분기를 트리 형태로 펼치며 탐색한다.

추론 연산을 늘릴수록 응답 품질은 대체로 좋아지지만 직선으로 끝없이 오르지는 않고 개선폭이 점점 줄어드는 **Diminishing Returns(체감효용)**가 나타난다. CoT 토큰 증가, Best-of-N 호출, PRM 실행, 트리 탐색 모두 응답 지연시간과 추론 비용을 크게 키우므로, 문제 난이도에 따라 연산 예산을 동적으로 배분하는 설계가 중요하다.

---

## 6. AI 하드웨어(GPU vs TPU vs LPU)와 배포 전략

### 6.1 하드웨어 아키텍처 비교

| 하드웨어 | 메모리·연산 구조 | 유리한 지점 | 제약 / 단점 |
|---|---|---|---|
| **GPU** | 범용 병렬 코어 + HBM | 높은 유연성, 거대한 CUDA 생태계, 학습과 다양한 추론에 모두 적합 | 높은 전력 소비, 공급망 병목, 디코딩 시 HBM 메모리 월 |
| **TPU** | 대규모 행렬 곱 전용 텐서 유닛 | Transformer 대규모 행렬 연산에서 뛰어난 전력 대비 성능 | **GCP 클라우드 전용**(온프레미스 서버에 직접 사서 꽂을 수 없음) |
| **LPU** | HBM 대신 칩 내부 초고속 **SRAM** 사용 | 메모리 월 회피, **초당 수천 토큰** 고속 추론(Test-Time Scaling에 적합) | 칩당 메모리 용량이 작아(약 230MB) 다수 칩 연결 필요 |

### 6.2 Cloud vs On-Premise vs Sovereign AI
- **Cloud**: 초기 하드웨어 투자나 유지보수 없이 즉시 확장할 수 있고 최신 H100/B200 클러스터에 바로 접근한다. 반면 24시간 대규모 상시 운영 시 장기 비용이 크고 민감 데이터가 외부 인프라로 나가게 된다.
- **On-Premise**: 데이터 주권·보안, 지식재산(IP) 보호, 서버를 상시 풀가동할 때의 장기 비용 효율 면에서 유리하다. 대신 물리 인프라 운영 난도가 만만치 않다(최신 Blackwell 서버 1대만 해도 특수 220V/30A 전력 회로와 액체 냉각 설비가 필요한 경우가 있다).
- **Sovereign AI (주권형 AI)**: 신뢰 경계 안에서 AI의 모든 요소를 자체 통제하는 운영 개념으로 네 가지 축을 따진다.
  1. **Data Residency (데이터 거주성)**: 민감 데이터가 어느 물리·법적 경계 안에서 저장·처리되는가
  2. **Model Control (모델 통제)**: 누가 모델을 검사·미세조정·업데이트·감사할 수 있는가
  3. **Infrastructure Control (인프라 통제)**: 퍼블릭·주권·프라이빗 클라우드, 온프레미스 중 어디서 운영하는가
  4. **Operational Control (운영 통제)**: 모니터링, 사고 대응, 접근 정책, 규정 준수를 누가 관리하는가

---

### 관련 문서
- 이전: [XAI, Privacy, Fairness, Adversarial Security](./xai-privacy-fairness-security.md)
- 에이전트 Verifier와 Harness 제어 계층: [Agentic AI: 아키텍처, 프로토콜(MCP·A2A), Harness Engineering, 자기 개선](../05-multimodal-and-agents/agentic-ai-and-harness.md)
- LLM 서빙 소프트웨어 최적화(GQA, FlashAttention, vLLM): [LLM 아키텍처, Scaling Laws, 추론 메모리 최적화](../03-sequence-and-llm/llm-scaling-and-inference.md)
- 다음 테마 (실습 기록): [미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping (ASN2, ASN3)](../07-labs-and-case-studies/maze-search-and-early-stopping.md)

[← 이전: XAI·프라이버시·공정성·보안](./xai-privacy-fairness-security.md) · [US6A 목차](../README.md) · [다음: 미로 탐색과 Early Stopping →](../07-labs-and-case-studies/maze-search-and-early-stopping.md)
