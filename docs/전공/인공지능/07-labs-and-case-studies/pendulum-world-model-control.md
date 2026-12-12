---
title: 진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5)
description: 5,000 크레딧·2,000 관측 저장 한도와 고정 모델·제어기 제약 아래 진자 Swing-Up & Balance를 위한 다환경 균형 수집(collect_data), horizon=8 롤아웃 로더(build_loader), Wrapped Angular Error 손실(compute_loss) 설계와 4종 아블레이션 실험 결과(제어 점수 2.29 → 64.34)
course: US6A
theme: 07-labs-and-case-studies
order: 21
tags: [Lab, ASN5, World-Model, Control, Dynamics, Rollout-Loss, Data-Collection, PyTorch]
---

# 진자 World Model 데이터 수집·롤아웃 학습·제어 설계 (ASN5)

물리 시뮬레이터, 소형 World Model 아키텍처, 학습 횟수(1,000 steps), 그리고 MPC 제어기(Controller)가 전부 고정된 상태에서 **데이터 수집 전략(`collect_data`)**, **학습 시퀀스 구성(`build_loader`)**, **손실 함수(`compute_loss`)** 세 군데만 수정해 진자(Pendulum)를 아래쪽에서 위로 세우고 유지하는 과제(`ASN5`)를 진행했다. 이론 배경은 [World Models, VLA, AI4Science](../05-multimodal-and-agents/world-models-vla-and-science.md)에 정리해두었고, 여기서는 설계 근거와 최종 4종 아블레이션 결과를 적어보았다.

---

## 1. 문제 구조, 예산 계산, 평가 기준

이 과제에서 제어기는 학습된 World Model을 내부 물리 시뮬레이터로 삼아 여러 후보 토크 시퀀스의 미래 궤적을 미리 굴려 본 뒤 최적 행동을 고른다. 모델 크기나 제어기 로직을 건드릴 수 없기 때문에, 결국 **World Model이 서로 다른 물리 조건에서 장기 궤적을 얼마나 정확하게 예측하느냐**가 제어 점수 전체를 결정한다.

### 예산 및 저장 규칙
- **총 수집 예산**: `5,000` 크레딧
  - 환경 초기화(`reset`): `5` 크레딧
  - 시간 한 칸 진행(`advance`): `1` 크레딧
  - 상태 관측(`observe`, 각도 $\theta$ 및 각속도 $\omega$): `1` 크레딧
  - 저장(`save`): 추가 크레딧 없음(저장 슬롯 1개 소모, 최대 **`2,000`개**)
- 필요 없는 관측을 버리거나 덮어쓸 수는 있지만, 이미 쓴 크레딧은 돌려받지 못한다.

산술부터 따져 보면 연속 궤적에서 관측 1개를 얻는 데 `advance(1) + observe(1) = 2` 크레딧이 든다. 저장 한도인 `2,000`개를 꽉 채우면 기본 진행·관측 비용만 약 `4,000` 크레딧이 빠져나가고 여유 예산은 `1,000` 크레딧 정도만 남는다. 따라서 `reset`을 남발하거나 관측을 마구 버리면 2,000개 슬롯을 다 채우기도 전에 크레딧이 바닥난다.

### 평가 지표
- 매 제어 평가는 진자가 아래쪽에 정지한 상태에서 시작해 `16초` 동안 진행한다.
- 위쪽(upright) 기준 **각도 오차 $< 0.3\text{ rad}$** AND **각속도 절댓값 $|\omega| < 1.0\text{ rad/s}$**를 만족하면 세워진 상태로 인정한다.
- 마지막 `4초` 동안의 유지 비율에 `100`을 곱하고, 세 조건군(**학습 조건 `seen`**, **새로운 파라미터 조합 `unseen`**, **보간 조건 `interpolation`**)의 평균을 동일 비중으로 반영해 3개 학습 시드로 평균 낸다.

---

## 2. 설계 1 (`collect_data`): 다환경 균형 배분과 Piecewise-Constant 입력

기본 starter 수집 코드가 제어 점수 `2.29`에 그친 원인은 크게 두 가지였다.
1. **컨텍스트 편중**: 단일 길이·마찰 환경(`medium_mid` 등)에서만 궤적을 모으면 모델이 입력 `context` 벡터(길이, 감쇠 마찰)에 따른 물리 동역학 차이를 전혀 배우지 못해 `interpolation`과 `unseen` 조건에서 예측이 틀어진다.
2. **상태 공간 탐색 부족**: 매 시점 독립적인 무작위 토크(`-1, 0, +1`)를 넣으면 앞뒤 힘이 서로 상쇄되어 진자가 아래쪽($\theta \approx \pi$) 근처에서만 깨작깨작 흔들린다. 정작 제어기가 가장 정밀하게 알아야 하는 **위쪽 균형점 부근($\theta \approx 0$)과 고속 스윙 구간**의 데이터가 비어 버린다.

이를 해결하기 위해 `collect_data`를 네 가지 원칙으로 다시 작성했다.
1. **허용된 7개 학습 환경(`TRAIN_CONTEXTS`)에 저장 슬롯 균등 배분**: `divmod(target, len(environment_ids))`로 모든 물리 조건에 균일한 쿼터를 할당해 컨텍스트 일반화의 기반을 마련했다.
2. **넓은 초기 상태 분포**: 첫 에피소드 이후에는 각도 $\theta \in [-\pi, \pi]$, 각속도 $\omega \in [-3.5, 3.5]$에서 균등 무작위 초기화해 위쪽 균형점 주변과 스윙업 전 구간을 모두 밟게 했다.
3. **Piecewise-Constant (구간 고정) 연속 토크**: `Uniform(-1.0, 1.0)`에서 연속 토크를 뽑아 `2~8`스텝(`hold_remaining`) 동안 일정하게 유지해 진자에 충분한 에너지가 들어가도록 했다.
4. **인접(Adjacent) 관측 유지**: 에피소드 안에서 스텝을 건너뛰지 않고 연속 저장해 이후 다단계 롤아웃 학습 윈도우를 낭비 없이 뽑을 수 있게 했다.

```python
def collect_data(api, rng, duration=2000, environment_id="medium_mid", theta=0.15, omega=0.0):
    target = min(max(int(duration), 0), api.limits.storage_observations)
    if target == 0:
        return api.export()

    other_envs = [name for name in TRAIN_CONTEXTS if name != environment_id]
    environment_ids = [environment_id] + list(rng.permutation(other_envs))
    environment_ids = environment_ids[:min(len(environment_ids), target)]
    base, remainder = divmod(target, len(environment_ids))

    for episode_index, name in enumerate(environment_ids):
        quota = base + (episode_index < remainder)
        if api.storage_remaining <= 0:
            break
        if api.credits_remaining < api.limits.reset_cost + api.limits.observation_cost:
            break

        if episode_index == 0:
            init_theta, init_omega = theta, omega
        else:
            init_theta = float(rng.uniform(-np.pi, np.pi))
            init_omega = float(rng.uniform(-3.5, 3.5))
        api.reset(name, init_theta, init_omega)

        action = 0.0
        hold_remaining = 0
        for reading_index in range(quota):
            if api.storage_remaining <= 0:
                break
            required = api.limits.observation_cost + (api.limits.step_cost if reading_index else 0)
            if api.credits_remaining < required:
                break
            if reading_index:
                if hold_remaining == 0:
                    action = float(rng.uniform(-1.0, 1.0))
                    hold_remaining = int(rng.integers(2, 9))
                api.advance(action)
                hold_remaining -= 1
            api.save(api.observe())

    return api.export()
```

---

## 3. 설계 2 (`build_loader`): 1-step 학습의 한계와 `horizon = 8` 롤아웃

단일 시점 예측($s_t, a_t \to \hat{s}_{t+1}$)만 학습하면 제어 환경에서 **오차 누적(Compounding Error)**에 곧바로 무너진다. 제어기는 추론할 때 모델이 직전에 뱉은 예측 $\hat{s}_{t+1}$을 다시 입력으로 넣어 수십 스텝 미래를 굴리는데(Auto-regressive Rollout), 학습 때 정답 상태 $s_t$만 보았던 모델에 미세 오차가 섞인 $\hat{s}_{t+1}$이 들어가면 분포 불일치(Exposure Bias)로 오차가 매 시점 눈덩이처럼 커진다.

```python
def build_loader(bundle, batch_size=128, seed=0):
    return make_loader(bundle, horizon=8, batch_size=batch_size, seed=seed)
```

인접 관측을 **`horizon = 8`** 길이의 윈도우로 묶어 학습시켰다. `horizon = 1`은 장기 롤아웃 안정성을 배우지 못하고, 반대로 `horizon`을 30~40처럼 너무 길게 잡으면 2,000개 저장 한도에서 뽑을 수 있는 독립 윈도우 수가 줄고 긴 BPTT 경로에서 초반 기울기가 불안정해진다. `horizon = 8`은 1,944개의 충분한 윈도우를 유지하면서 다단계 자기회귀 오차를 역전파로 직접 교정할 수 있는 절충점이었다.

---

## 4. 설계 3 (`compute_loss`): 각도 주기성($\mathbb{S}^1$)과 허용 오차 스케일링

손실 함수에는 물리 시스템 특유의 두 가지 수학적 조건을 반영했다.

### 4.1 Wrapped Angular Error ($\mathbb{S}^1$ 경계 불연속 제거)
각도 $\theta$는 직선이 아니라 주기 $2\pi$를 갖는 원($\mathbb{S}^1$) 위의 값이다. 실제 각도가 $+\pi - 0.01\text{ rad}$이고 예측이 $-\pi + 0.01\text{ rad}$라면 물리적으로는 거의 같은 위치($0.02\text{ rad}$ 차이)다. 그런데 단순 뺄셈 MSE $(\hat{\theta} - \theta)^2$는 이를 $(2\pi - 0.02)^2 \approx 39.2$라는 엉뚱하게 큰 오차로 계산해 $\pm\pi$ 경계에서 잘못된 기울기를 만들어 낸다.

삼각함수 항등식으로 두 각도의 차이를 항상 $[-\pi, \pi]$ 범위의 최단 호 길이로 감싸는 **Wrapped Angular Error**를 적용했다.

$$
e_\theta = \operatorname{atan2}\!\big(\sin(\hat{\theta} - \theta),\, \cos(\hat{\theta} - \theta)\big)
$$

### 4.2 제어 허용 오차 비율에 맞춘 차원 가중치
평가 기준을 보면 세워진 상태의 허용 범위가 **각도 $< 0.3\text{ rad}$**, **각속도 $< 1.0\text{ rad/s}$**다. 각도 $1\text{ rad}$ 오차가 각속도 $1\text{ rad/s}$ 오차보다 제어 성공에 약 $3.3$배 더 민감하므로 각도 오차를 `0.3`으로 나누어 스케일을 맞췄고, `horizon = 8` 전체 시점을 미분 가능한 자기회귀 롤아웃으로 전개해 평균 손실을 계산했다.

$$
\ell_t = \left(\frac{e_{\theta, t}}{0.3}\right)^2 + (\hat{\omega}_t - \omega_t)^2, \qquad
L = \frac{1}{H}\sum_{t=1}^{H} \ell_t
$$

```python
def compute_loss(model, batch):
    states = batch["states"]       # (B, H+1, 2): [theta, omega]
    actions = batch["actions"]     # (B, H)
    context = batch["context"]     # (B, C): [length, damping]
    predicted = states[:, 0]
    step_losses = []

    for step in range(actions.shape[1]):
        # 정답 상태가 아닌 직전 예측을 다음 입력으로 넣어 롤아웃 오차를 직접 역전파
        predicted = model(predicted, actions[:, step], context)
        target = states[:, step + 1]
        angle_delta = predicted[:, 0] - target[:, 0]
        angle_error = torch.atan2(torch.sin(angle_delta), torch.cos(angle_delta))
        velocity_error = predicted[:, 1] - target[:, 1]
        step_losses.append((angle_error / 0.3).square() + velocity_error.square())

    return torch.stack(step_losses, dim=1).mean()
```

---

## 5. 아블레이션 실험 결과와 분석

네 가지 조합(`starter`, `collection_only`, `loss_only`, `both`)을 3개의 새 학습 시드에서 각각 1,000 스텝씩 학습해 평균 낸 결과를 정리해보았다. 예측 오차는 30스텝 열린 루프 롤아웃(`H=30`) 기준이며, 최종 제어 점수는 `seen_conditions`, `novel_combinations`, `interpolation` 세 평가군의 동일 비중 평균이다.

![ASN5 진자 World Model 아블레이션 비교 결과](../assets/asn5-pendulum-ablation.svg)

| Variant | 제어 점수 (↑) | H=30 각도 MAE (↓) | H=30 각속도 MAE (↓) | 수집 크레딧 | 저장 관측 | 평균 학습 시간 |
|---|---:|---:|---:|---:|---:|---:|
| **starter** (기본 수집 + 1-step 손실) | 2.29 | 0.6604 rad | 1.8141 rad/s | 4,004 | 2,000 | 2.83 s |
| **collection_only** (개선 수집 + 1-step 손실) | 0.00 | 1.5918 rad | 3.1301 rad/s | 4,028 | 2,000 | 3.09 s |
| **loss_only** (기본 수집 + rollout 손실) | 5.15 | 0.6225 rad | 1.7306 rad/s | 4,004 | 2,000 | 12.04 s |
| **both** (개선 수집 + rollout 손실) | **64.34** | **0.0692 rad** | **0.1311 rad/s** | 4,028 | 2,000 | 10.97 s |

### 5.1 조건군별 `H=30` 장기 예측 오차 비교

| 평가 조건군 | `starter` 각도 / 각속도 MAE | `collection_only` 각도 / 각속도 MAE | `loss_only` 각도 / 각속도 MAE | `both` 각도 / 각속도 MAE |
|---|---:|---:|---:|---:|
| **seen_conditions** | 0.5434 / 1.7604 | 1.4815 / 3.1396 | 0.5568 / 1.7571 | **0.0468 / 0.1110** |
| **interpolation** | 0.4458 / 1.3712 | 1.5941 / 3.2060 | 0.4125 / 1.3627 | **0.0350 / 0.0615** |
| **novel_combinations** | 0.9918 / 2.3107 | 1.6998 / 3.0447 | 0.8983 / 2.0720 | **0.1258 / 0.2208** |
| **extrapolation** | 0.6692 / 1.7347 | 1.5270 / 2.7854 | 0.6344 / 1.6387 | **0.0516 / 0.1446** |

### 5.2 결과 해석
- **수집 예산 준수**: 7개 학습 환경(`resets = 7`, `physical_steps = 1,993`, `observations = 2,000`)을 모두 균등하게 모으면서 `4,028 / 5,000` 크레딧(`972` 크레딧 여유)과 `2,000 / 2,000` 저장 한도를 만족했고, `horizon = 8` 기준 `1,944`개의 학습 윈도우를 확보했다.
- **`collection_only`가 `0.00`점으로 떨어진 이유**: 막상 돌려보고 가장 흥미로웠던 지점이다. 7개 환경에서 넓은 각도($[-\pi, \pi]$)와 빠른 회전 구간을 수집하면 $\pm\pi$ 경계를 넘나드는 전이가 대량으로 들어간다. 이걸 Wrapped Angular Error와 다단계 롤아웃 없는 기본 1-step 유클리드 손실로 학습시키니, 경계 불연속과 오차 누적 때문에 오히려 예측 오차가 `1.5918 rad`로 악화되어 제어 점수가 0이 나왔다.
- **`loss_only`의 한계 (`5.15`점)**: 반대로 롤아웃 손실과 각도 래핑만 적용해도 데이터가 단일 환경과 좁은 운동 범위에 갇혀 있으면 `novel_combinations`(`0.8983 rad`)과 스윙업 구간 동역학을 배우지 못해 점수가 거의 오르지 않았다.
- **두 설계의 상호 보완 (`both = 64.34`점)**: 다환경·광범위 데이터 수집과 `horizon = 8` Wrapped Rollout 손실을 같이 걸어야만 `H=30` 각도 MAE가 `0.6604 → 0.0692 rad`로 약 `9.5배`, 각속도 MAE가 `1.8141 → 0.1311 rad/s`로 약 `13.8배` 줄어들었다. 보간 조건(`0.0350 rad`)과 외삽 조건(`0.0516 rad`)에서도 낮은 오차를 유지해 MPC 제어기가 실제로 진자를 세우고 균형을 잡을 수 있었다.

---

### 관련 문서
- 이론 배경: [World Models, VLA, AI4Science](../05-multimodal-and-agents/world-models-vla-and-science.md)
- 로보틱스 물리 모델 확장: [Physical AI: Action Data 병목, VLA, 비라벨 비디오·합성 데이터, Sim-to-Real](../05-multimodal-and-agents/physical-ai-and-sim-to-real.md)
- 자기회귀 Exposure Bias 비교: [RNN, LSTM/GRU, Seq2Seq, Attention](../03-sequence-and-llm/rnn-to-attention.md)
- 이전 실습: [PACS 도메인 일반화 실험: Photo → Sketch 17.3% → 52.18% (ASN4)](./pacs-ood-domain-generalization.md)
- 다음 테마: [규칙과 물리 법칙의 결합: Neuro-Symbolic AI, PINN, Neural Operators](../08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md)

[← 이전: PACS OOD 실험](./pacs-ood-domain-generalization.md) · [US6A 목차](../README.md) · [다음: Neuro-Symbolic AI와 PINN →](../08-frontier-ai-paradigms/neuro-symbolic-and-pinn.md)
