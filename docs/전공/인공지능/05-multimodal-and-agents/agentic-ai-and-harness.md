---
title: Agentic AI: 아키텍처, 프로토콜(MCP·A2A), Harness Engineering, 자기 개선
description: GenAI·AI Agents·Agentic AI의 구조 변화, Planner·Tools·Memory·Verifier 아키텍처, MCP와 A2A 프로토콜, Multi-Agent 협업과 Cascade Failure, Harness Engineering, Persistent Agents(OpenAI Dots, Pickle), Experience Memory와 Skill Library
course: US6A
theme: 05-multimodal-and-agents
order: 15
tags: [Agentic-AI, MCP, A2A, Multi-Agent, Harness-Engineering, Persistent-Agents, Skill-Library]
---

# Agentic AI: 아키텍처, 프로토콜(MCP·A2A), Harness Engineering, 자기 개선

기존 생성형 AI(GenAI)는 고정된 프롬프트를 받아 텍스트나 코드를 한 번 생성하고 끝나는 구조다. 질문에 답을 적는 용도라면 충분하지만, 직접 파일을 고치고 테스트를 돌려 실패 원인을 확인한 뒤 계획을 수정하는 식의 실무 작업에는 손발이 묶여 있다. **Agentic AI**는 모델 바깥에 계획, 도구 실행, 상태 저장, 검증 루프를 붙여 주어진 목표(Objective)에 도달할 때까지 관측과 수정을 반복하도록 설계한 시스템이다. 아키텍처 구성부터 프로토콜(MCP·A2A), Harness Engineering, 자기 개선 루프까지 순서대로 정리해보았다.

![Agentic AI 아키텍처, 프로토콜 및 Harness Engineering 스택](../assets/agentic-ai-stack.svg)

---

## 1. GenAI에서 AI Agents, Agentic AI로의 변화

단일 질의응답 모델이 자율 실행 시스템으로 넘어오면서 달라지는 지점은 실행 루프, 메모리 유지 범위, 자율성 수준 세 가지다.

| 구분 | 실행 구조 | Memory | Autonomy | 대표 적용 범위 |
|---|---|---|---|---|
| **GenAI** | `Input → Model → Output` | Stateless | None | 텍스트·코드 생성, 요약 |
| **AI Agents** | `Goal → Agent → Tools → Output` | Episodic (세션 단위) | Limited | API 호출 기반 작업 실행, 기본 [RAG](../03-sequence-and-llm/peft-and-alignment.md) |
| **Agentic AI** | `Objective → Sub-Agents ⇄ (Tools + Memory) → Output` | Persistent (세션 간 유지) | Full | 자율 워크플로, 문맥 기반 의사결정, 적응형 방어 |

LLM 자체는 확률적으로 다음 토큰을 예측하는 추론 엔진일 뿐이다. 이를 실제 환경에서 일하는 시스템으로 쓰려면 추론 결과를 외부 액션으로 연결하고, 그 실행 결과를 다시 입력으로 되돌리는 주변 아키텍처가 필요하다.

---

## 2. Agent 아키텍처: Planner, Tools, Memory, Verifier

목표 지향 루프를 구성하는 기본 모듈은 네 가지다.

- **Planner**: 상위 목표를 실행 가능한 하위 작업(Sub-task)으로 분해하고, 중간 결과에 따라 실행 순서를 다시 조정한다.
- **Tools**: 에이전트를 웹 브라우저, REST API, 터미널, 데이터베이스, GUI 같은 외부 환경과 연결한다. 모델 기억에만 의존할 때 생기는 [Hallucination](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)을 실제 조회와 실행 결과로 대체할 수 있다.
- **Memory**: 작업 진행 상태, 사용자 선호, 이전 시행착오 결과를 기록해 다음 의사결정에 반영한다.
- **Verifier**: 최종 실행이나 응답 반환 전에 산출물이 원래 목표와 제약 조건을 충족하는지 점검한다.

실제 운영 환경에서는 이 네 모듈에 데이터 기반, 다단계 추론, 안전성, 사후 평가 체계를 더해 8단계 구조로 확장해 쓴다.

```text
1. Foundations (데이터 인프라·연결성) ──▶ 2. Memory (Knowledge Base·사용자 이력·Long-Term Memory)
                                              │
3. Planning (목표 설정·분해·동적 스케줄) ◀─────┘
      │                       │
      ▼                       ▼
5. Reasoning               4. Tools (API·소프트웨어 연동·자율 액션·도구 개선)
(다단계 추론·문맥 통합)            │
      │                       ▼
      └──────────────────▶ 6. Safety (거버넌스·보안·강건성·정렬 검증)
      │
      ▼
7. Feedback Loop (성공·실패 분석·전략 개선) ──▶ 8. Evaluation (성능 지표·정기 감사)
```

단순 챗봇이라면 헛소리를 해도 텍스트로 끝나지만, 터미널과 API 권한을 쥔 에이전트에서는 [Prompt Injection](../06-trustworthy-and-scalable-ai/xai-privacy-fairness-security.md)이나 잘못된 추론 한 번이 파일 삭제나 권한 오남용으로 이어진다. 따라서 **Safety**와 **Verifier**는 선택 기능이 아니라 실행 경로 안에 반드시 들어가야 하는 검증 단계다.

---

## 3. 표준 통신 프로토콜: MCP와 A2A

에이전트가 붙어야 할 외부 도구와 협업할 다른 에이전트가 늘어나면, 각 조합마다 별도 연동 코드를 짜는 방식은 유지보수 비용이 금세 감당이 안 된다. 이 연동 레이어를 표준화하려는 규격이 **MCP**와 **A2A**다.

- **MCP (Model Context Protocol)**: AI 모델과 외부 도구·데이터 소스(파일 시스템, DB, Git, SaaS API 등) 사이의 공통 인터페이스다. 에이전트의 Memory·Cognition·Planning 계층이 표준 요청(Request)을 보내면 MCP 서버가 외부 환경과 상호작용해 응답(Response)을 돌려준다.
- **A2A (Agent-to-Agent Protocol)**: 서로 다른 에이전트끼리 통신하고 작업을 위임하기 위한 수평 프로토콜이다. 상대 에이전트의 기능을 확인하는 **Capability Discovery**, 구조화된 **Task Delegation**, **Shared State** 유지, **Secure Communication** 채널을 정의한다.

| 비교 항목 | MCP (Model Context Protocol) | A2A (Agent-to-Agent Protocol) |
|---|---|---|
| **연결 대상** | 에이전트(모델) ↔ 외부 도구·데이터 소스 | 에이전트 ↔ 다른 에이전트 |
| **통합 방향** | 수직 연동 (도구 호출·컨텍스트 조회) | 수평 협업 (작업 위임·워크플로 조율) |
| **제공 기능** | 도구 스키마 노출, 리소스 접근, 실행 요청/응답 | Capability Discovery, Task 관리, 공유 상태, 보안 통신 |
| **관계** | 서로 대체 관계가 아님: 개별 에이전트는 MCP로 도구를 쓰고, 에이전트 간 협업은 A2A로 처리 |

---

## 4. Multi-Agent Collaboration과 실패 전파

표준 프로토콜로 여러 에이전트를 엮을 수 있게 되면, 에이전트 하나에 모든 역할과 긴 컨텍스트를 몰아넣는 대신 작업을 전문 에이전트들로 나눌 수 있다.

### 4.1 Orchestrator와 병렬 실행 구조
1. **Task Decomposition**: 복잡한 요청을 탐색, 코드 수정, 검증, 인용 정리 같은 하위 작업으로 분해한다.
2. **Parallel Execution**: 여러 Subagent가 할당된 하위 작업을 독립적으로 동시에 수행한다.
3. **Coordination & Integration**: **Lead Agent (Orchestrator)**가 공유 메모리와 각 Subagent의 중간 산출물을 취합해 최종 결과로 통합한다.

```text
User Request ─▶ Lead Agent (Orchestrator: search, MCP tools, memory, run_subagent)
                   ├──▶ Search Subagent 1 ──┐
                   ├──▶ Search Subagent 2 ──┼─▶ 중간 결과 취합
                   ├──▶ Search Subagent 3 ──┘         │
                   └──▶ Citations / Verifier Subagent ◀┘
                                    │
                                    ▼
                              Final Report
```

### 4.2 Multi-Agent Failures
다만 에이전트를 여럿 붙이면 병렬성은 좋아지는 대신, 단일 에이전트에서는 드물던 시스템 실패가 나타난다.

- **Error Propagation (Cascade Failure)**: 앞 단계 에이전트가 잘못된 정보나 검증되지 않은 추측을 메시지로 넘기면, 다음 에이전트가 이를 검증된 사실로 받아들이고 추론을 이어가면서 오류가 파이프라인 전체로 퍼진다.
- **Coordination Failures**: 에이전트가 자신의 역할 범위를 오해하거나, 다른 에이전트가 수집한 근거(Evidence)를 무시하고 잘못된 제안을 그대로 따라 작업이 꼬인다.

에이전트가 늘어날수록 프롬프트 문구만 다듬어서는 이런 실패를 막기 어렵다. 결국 모델 바깥의 실행 환경과 검증 절차 자체를 엔지니어링하는 계층이 필요해진다.

---

## 5. 확률적 모델의 제어 계층: Harness Engineering

LLM은 본질적으로 **확률적(Probabilistic)** 모델이다. 같은 지시를 주어도 도구 인자 형식을 틀리거나, 검증 없이 완료를 선언하거나, 같은 실수를 반복하는 상황이 간헐적으로 생긴다. **Agent Harness**는 모델 바깥을 감싸 이러한 확률적 거동을 예측 가능하고 복구 가능한 시스템으로 바꾸는 제어 계층이다.

에이전트 설계 범위도 이에 따라 세 층으로 넓어졌다.

| 계층 | 다루는 대상 | 구체적 설계 요소 |
|---|---|---|
| **Prompt Engineering** | *What to Say* | 단일 턴 지시문, 역할 정의, 출력 형식, Few-shot 예시 |
| **Context Engineering** | *What to See* | 모델에 노출할 컨텍스트 선별, RAG 검색 결과, 메모리 요약, 도구 스키마 관리 |
| **Harness Engineering** | *Build the World* | 샌드박스 실행 환경, 권한·안전 가드레일, 자동 Verifier, 재시도·롤백 및 실패 복구 루프 |

모델이 매번 한 번에 완벽하게 해내기를 기대하는 대신, 실수가 나더라도 테스트와 검증기가 이를 붙잡아 다음 반복에서 고치도록 루프를 짜 두는 편이 훨씬 현실적이다. 기본적인 Harness 복구 루프를 의사코드로 적어보았다.

```python
def run_with_harness(goal, max_steps=20):
    state = load_persistent_state(goal)
    for step in range(max_steps):
        action = planner.decide(goal, context=build_context(state))
        if not safety_guard.allow(action):
            state.record_blocked(action, reason="policy_violation")
            continue

        result = sandbox.execute_tool(action)
        state.append_observation(action, result)

        verdict = verifier.check(goal, state, result)
        if verdict.passed:
            save_persistent_state(state)
            return verdict.output
        if verdict.recoverable:
            # 실패 로그와 진단 결과를 다음 턴 관측으로 주입해 수정을 유도
            state.record_feedback(verdict.diagnostics)
        else:
            rollback_environment(state.checkpoint)
            break
    return escalate_to_human(state)
```

도구 실행이 실패하거나 테스트가 깨졌을 때 오류 로그를 구조화해 다음 턴 관측으로 돌려주면 에이전트가 스스로 가설을 고쳐 재시도할 수 있고, 복구 불가능한 상태에서는 체크포인트로 롤백해 피해를 막는다.

---

## 6. Persistent Agents와 자기 개선 루프

Harness로 단일 작업의 신뢰성을 확보하더라도, 대화가 끝나면 상태가 날아가는 기존 챗봇(`Prompt → Response → End`) 구조에서는 장시간 작업을 이어갈 수 없다. 수 시간에서 수 일에 걸친 작업을 처리하려면 상태를 영속화하고, 과거 실행 경험을 다음 세션에 재활용하는 구조가 필요하다.

### 6.1 Persistent Agents와 Always-On 사례
장기 실행 에이전트(Long-Running Agent)는 대략 세 계층으로 동작한다.
- **L1: Setup & Goal**: 사용자의 상위 목표(예: 앱 구현, 장기 프로젝트 모니터링)를 받아 모델 설정과 목표 상태를 정의한다.
- **L2: Agentic Loop (Active Phase)**: `while` 루프 형태로 하위 계획 수립, 도구(Git, API, 터미널) 호출, 관측, 자기 수정을 장시간 반복한다.
- **L3: Stateful Memory & Persistence**: 진행 내역, 실행 이력, 산출물을 DB나 Git 같은 영속 저장소에 동기화해 중단 이후에도 같은 지점에서 이어서 실행한다.

실제 서비스에서는 **OpenAI Dots**(세션이 끝나도 문맥을 기억하며 연결된 앱과 전용 클라우드 컴퓨터로 장기 목표를 능동 수행하는 Persistent Agent)와 **Pickle**(전화, 예약, 온라인 작업 등 일상적인 외부 상호작용을 대행하는 개인화 에이전트)이 이 방향을 보여 준다.

### 6.2 Self-Improving Agents: Experience Memory와 Skill Library
매 세션마다 백지에서 같은 시행착오를 되풀이하면 비용도 낭비되고 성능도 제자리걸음이다. **Self-Improving Agent**는 모델 가중치를 매번 재학습하지 않고도 실행 경험을 외부 메모리와 절차로 축적해 다음 세션의 효율을 끌어올린다.

1. **Learning from Execution**: 성공한 작업과 실패한 작업의 실행 로그를 분석해 유효했던 전략과 실패 원인을 가려낸다.
2. **Memory Distillation**: 세션 대화와 도구 호출 이력에서 재사용 가능한 지식만 추려 영속 **Memory Store**에 저장한다.
3. **Knowledge Reuse (Skill Library)**: 검증된 워크플로를 문서화된 지침과 실행 코드가 묶인 **Skill** 단위로 저장해 두고, 새 작업을 받을 때 관련 스킬을 불러와 적용한다.

```text
anthropic_brand/
├── SKILL.md           # YAML Frontmatter(name, description) + 절차·규칙 본문
├── docs.md            # 상세 참조 문서
├── slide-decks.md     # 도메인별 가이드
└── apply_template.py  # 재사용 가능한 실행 스크립트
```

`SKILL.md` 상단의 YAML Frontmatter에 스킬의 이름과 적용 조건을 짧게 적어 두면, 에이전트가 모든 문서를 매번 컨텍스트에 올리지 않고 필요한 시점에만 골라 읽을 수 있다. 반복되는 절차를 검증된 지침과 스크립트로 고정해 두면 매번 확률적 추론에 기대는 비중이 줄어들어 재현성도 함께 높아진다.

---

### 관련 문서
- 이전: [World Models, VLA, AI4Science](./world-models-vla-and-science.md)
- 다음: [Physical AI: Action Data 병목, VLA, 비라벨 비디오·합성 데이터, Sim-to-Real](./physical-ai-and-sim-to-real.md)
- 도구 호출과 검색 기반 생성: [LLM 미세조정(PEFT), Alignment, RAG](../03-sequence-and-llm/peft-and-alignment.md)
- 환각·보안·Verifier 배경: [AI Safety와 배포 확장성](../06-trustworthy-and-scalable-ai/safety-and-deployment-scale.md)
- 형식 솔버 결합 추론: [규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators](../08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md)

[← 이전: World Models, VLA, AI4Science](./world-models-vla-and-science.md) · [US6A 목차](../README.md) · [다음: Physical AI와 Sim-to-Real →](./physical-ai-and-sim-to-real.md)
