---
title: US6A 인공지능 목차
description: 고전 탐색과 머신러닝, 딥러닝, Transformer·LLM, 생성 모델, 멀티모달·World Model·Agentic AI·Physical AI, AI 안전성·배포, 실습 과제, Neuro-Symbolic·PINN·Quantum ML 정리
course: US6A
tags: [AI, Deep-Learning, LLM, Generative-AI, Multimodal, Agentic-AI, Physical-AI, AI-Safety, Neuro-Symbolic, PINN, Quantum-ML]
---

# US6A 인공지능 (Artificial Intelligence)

US6A 강의 슬라이드, 필기, 실습 노트북, 과제를 8개 주제 폴더와 23개 문서로 분리해 정리했다.

![US6A 개념 지도](./assets/ai-evolution-map.svg)

---

## 01. 고전 AI와 머신러닝 기초 (`01-foundations`)

1. [상태 공간 탐색과 전문가 시스템](./01-foundations/search-and-planning.md) — BFS, DFS, IDDFS, UCS, Greedy, A*, MCTS, 전문가 시스템
2. [고전 머신러닝 알고리즘과 학습 패러다임](./01-foundations/classical-ml-paradigms.md) — 지도·비지도·자기지도·강화학습, 선형/로지스틱 회귀, KNN, SVM, 트리, 랜덤 포레스트, K-Means, PCA

## 02. 딥러닝 학습과 시각 표현 (`02-deep-learning`)

3. [신경망의 계산, 역전파, 과적합](./02-deep-learning/neural-nets-and-backprop.md) — 퍼셉트론, MLP, 활성화 함수, MSE/Cross-Entropy, 역전파, SGD/Adam, L1/L2/Dropout/Early Stopping
4. [Gradient Vanishing, 학습 안정화, Data Augmentation](./02-deep-learning/training-stability-and-data.md) — 계층적 표현(t-SNE), 기울기 소실 실험, Xavier/He, Residual Connection, BatchNorm/LayerNorm, 증강·Mixup·CutMix·TTA
5. [CNN, Transfer Learning, Self-Supervised Learning](./02-deep-learning/cnn-transfer-and-ssl.md) — 합성곱 구조와 구성 요소, 전이학습, MAE·SimCLR 등 자기지도학습

## 03. 시퀀스 모델링과 LLM (`03-sequence-and-llm`)

6. [RNN, LSTM/GRU, Seq2Seq, Attention](./03-sequence-and-llm/rnn-to-attention.md) — BPTT, 게이트 구조, 정적 워드 임베딩, Seq2Seq 문맥 병목, Teacher Forcing, Beam Search, BLEU, Attention(Q/K/V)
7. [Transformer 구조와 KV Cache](./03-sequence-and-llm/transformer-architecture.md) — Positional Encoding, Scaled Dot-Product/Multi-Head Attention, 문맥 임베딩('bank' 실험), Masked Self-Attention, KV Cache
8. [LLM 아키텍처, Scaling Laws, 추론 메모리 최적화](./03-sequence-and-llm/llm-scaling-and-inference.md) — BPE, Encoder/Decoder/MoE, RoPE, Kaplan/Chinchilla/Inference-Optimal, Grokking, Model Collapse(G-Vendi), HBM·GQA·FlashAttention·vLLM PagedAttention
9. [LLM 미세조정(PEFT), Alignment, RAG](./03-sequence-and-llm/peft-and-alignment.md) — Full FT 메모리 비용, Adapter·LoRA·QLoRA(NF4), Few-shot·CoT, SFT·RLHF(PPO)·DPO·GRPO, RAG와 Vector Search

## 04. 생성형 AI (`04-generative-ai`)

10. [생성 모델 기초: KL Divergence, VAE, GAN](./04-generative-ai/vae-and-gan.md) — Explicit vs Implicit 밀도, KL Divergence와 log-likelihood, VAE(ELBO, Reparameterization Trick), GAN(Minimax)
11. [Diffusion 모델과 조건 제어: DDPM, LDM, DiT, CFG, ControlNet](./04-generative-ai/diffusion-and-control.md) — Forward/Reverse 수식, 노이즈 예측과 U-Net, Latent Diffusion, DiT, Cross-Attention, CG/CFG, ControlNet
12. [차세대 생성 모델: Flow Matching, VAR, LLaDA, Video](./04-generative-ai/next-gen-generation.md) — ODE 속도장(Flow Matching), Scale-wise AR(VAR), Masked Text Diffusion(LLaDA), Spatio-Temporal Video Diffusion

## 05. 멀티모달, World Model, Agentic·Physical AI (`05-multimodal-and-agents`)

13. [멀티모달 정렬과 VLM: CLIP, ImageBind, LLaVA, Chameleon, Omni](./05-multimodal-and-agents/multimodal-alignment-and-vlm.md) — Symmetric CE 대조학습, Zero-shot 분류, Modality Gap, Frozen Connector, Unified Tokenization, Video-VLM, Native Audio
14. [World Models, VLA, AI4Science](./05-multimodal-and-agents/world-models-vla-and-science.md) — 픽셀 예측의 한계, V-JEPA 2 vs Genie 4, RT-2와 Action Token, 물리적 정밀도 문제, AlphaFold·RFdiffusion·AlphaGenome 2
15. [Agentic AI: 아키텍처, 프로토콜(MCP·A2A), Harness Engineering, 자기 개선](./05-multimodal-and-agents/agentic-ai-and-harness.md) — Planner·Tools·Memory·Verifier, MCP vs A2A, Multi-Agent 협업과 Cascade Failure, Harness Engineering, Persistent Agents(Dots·Pickle), Experience Memory와 Skill Library
16. [Physical AI: Action Data 병목, VLA, 비라벨 비디오·합성 데이터, Sim-to-Real](./05-multimodal-and-agents/physical-ai-and-sim-to-real.md) — Action Data 병목과 Embodiment Gap, RT-2·$\pi_0 \to \pi_{0.7}$·GR00T, LAPA·V-JEPA 2-AC, Isaac Sim/Lab·Cosmos·GR00T-Dreams, Sim-to-Real Gap, Gemini Robotics 2.5

## 06. AI 신뢰성과 배포 확장성 (`06-trustworthy-and-scalable-ai`)

17. [XAI, Privacy, Fairness, Adversarial Security](./06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md) — CBM·Grad-CAM·LIME·Circuit Analysis, Machine Unlearning·Differential Privacy, 공정성 정의 3가지, FGSM·Backdoor·Prompt Injection과 방어
18. [AI Safety와 배포 확장성: 환각, 아첨, 경량화, 하드웨어, Sovereign AI](./06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md) — LLM/VLM 환각, RAG 지식 충돌, Visual Grounding·VCD, Sycophancy, DeepFake·워터마킹, 양자화·가지치기·증류, Test-Time Scaling, GPU/TPU/LPU, On-prem/Cloud/Sovereign AI

## 07. 실습 및 과제 기록 (`07-labs-and-case-studies`)

19. [미로 탐색(BFS·DFS·A*)과 MNIST Early Stopping (ASN2, ASN3)](./07-labs-and-case-studies/maze-search-and-early-stopping.md)
20. [PACS 도메인 일반화 실험: Photo → Sketch 17.3% → 52.18% (ASN4)](./07-labs-and-case-studies/pacs-ood-domain-generalization.md)
21. [진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5: 제어 점수 2.29 → 64.34)](./07-labs-and-case-studies/pendulum-world-model-control.md)

## 08. 차세대 AI 패러다임 (`08-frontier-ai-paradigms`)

22. [규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators](./08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md) — System 1 vs System 2, Modular Integration·LTN·Symbolic Embedding, AlphaGeometry, 자동 미분 기반 PINN($L_{\text{data}} + L_{\text{physics}} + L_{\text{boundary}}$), Forward/Inverse 문제, Neural Operators
23. [Quantum Machine Learning: NISQ, VQC, Barren Plateaus, QNG](./08-frontier-ai-paradigms/quantum-machine-learning.md) — 중첩·얽힘, NISQ 시대와 $T_2$ 제약(Nighthawk r2/r3), Variational Quantum Circuits(Feature Map·Ansatz), Barren Plateaus 원인, Quantum Natural Gradient(QFIM)

---

[← 전체 목록](../README.md)
