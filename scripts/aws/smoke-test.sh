#!/usr/bin/env bash
# Budget-guarded smoke test for the Fargate deployment in docs/ECS.md.
# NOT RUN for the portfolio: AWS provisioning has not been authorized. Nothing here creates
# resources unless you pass the `deploy` phase AND set SURFACE_CONFIRM_SPEND=yes.
#
#   scripts/aws/smoke-test.sh preflight   # local only: tools, template lint, image architecture
#   scripts/aws/smoke-test.sh budget      # creates a monthly cost budget + alert (needs confirmation)
#   scripts/aws/smoke-test.sh smoke       # against a deployed stack: health, one live job, brief, drill
#   scripts/aws/smoke-test.sh teardown    # deletes the dedicated stack and ECR repository
#
# Deployment itself is the runbook in docs/ECS.md (ECR push + cloudformation deploy).
set -euo pipefail
phase=${1:-preflight}
STACK=${SURFACE_STACK:-surface-portfolio}
REPO=${SURFACE_REPO:-surface-portfolio}
BUDGET_USD=${SURFACE_BUDGET_USD:-10}
OUT=${SURFACE_SMOKE_OUT:-tmp/aws-smoke-$(date -u +%Y%m%dT%H%M%SZ).json}

need() { command -v "$1" >/dev/null || { echo "missing tool: $1" >&2; exit 1; }; }
confirm() {
  [[ "${SURFACE_CONFIRM_SPEND:-}" == "yes" ]] || {
    echo "Refusing: this phase can incur AWS charges. Re-run with SURFACE_CONFIRM_SPEND=yes." >&2; exit 2; }
}

case "$phase" in
preflight)
  need docker; need cfn-lint; need jq; need curl
  cfn-lint infra/ecs.yaml
  docker buildx build --platform linux/arm64 -t surface:smoke --load . >/dev/null
  [[ $(docker image inspect surface:smoke --format '{{.Architecture}}') == arm64 ]]
  [[ $(docker run --rm --entrypoint id surface:smoke -u) == 1000 ]]
  echo "preflight ok: template lints, arm64 image builds and runs as UID 1000"
  ;;
budget)
  need aws; confirm
  : "${SURFACE_ALERT_EMAIL:?set SURFACE_ALERT_EMAIL for the budget notification}"
  account=$(aws sts get-caller-identity --query Account --output text)
  aws budgets create-budget --account-id "$account" \
    --budget "{\"BudgetName\":\"$STACK\",\"BudgetLimit\":{\"Amount\":\"$BUDGET_USD\",\"Unit\":\"USD\"},\"TimeUnit\":\"MONTHLY\",\"BudgetType\":\"COST\"}" \
    --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":50,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$SURFACE_ALERT_EMAIL\"}]}]"
  echo "budget $STACK: \$$BUDGET_USD/month, alert at 50%"
  ;;
smoke)
  need aws; need jq; need curl
  : "${SURFACE_HOST:?set SURFACE_HOST to the certificate hostname}"
  base="https://$SURFACE_HOST"
  t0=$(date +%s)
  for _ in $(seq 1 30); do curl -fsS "$base/api/health" >/dev/null && break; sleep 2; done
  tg=$(aws cloudformation describe-stack-resource --stack-name "$STACK" --logical-resource-id Target \
       --query StackResourceDetail.PhysicalResourceId --output text)
  healthy=$(aws elbv2 describe-target-health --target-group-arn "$tg" \
       --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])")
  [[ "$healthy" -ge 2 ]] || { echo "expected 2 healthy targets, saw $healthy" >&2; exit 1; }
  # One real job: the public KCNQ1 allele (live scientific APIs + xAI, ~2 min, ~\$0.01 of model use).
  run=$(uuidgen | tr 'A-Z' 'a-z')
  curl -fsS -X POST "$base/api/test-trigger" -H 'Content-Type: application/json' \
    -d "{\"runId\":\"$run\",\"variant\":\"11:g.2570731C>T\",\"clinicalContext\":\"long_qt\"}" >/dev/null
  submitted=$(date +%s)
  # Replacement drill: stop one task while the job is active; ECS must restore 2 healthy targets.
  sleep 20
  cluster=$(aws cloudformation describe-stack-resource --stack-name "$STACK" --logical-resource-id Cluster \
       --query StackResourceDetail.PhysicalResourceId --output text)
  task=$(aws ecs list-tasks --cluster "$cluster" --query 'taskArns[0]' --output text)
  aws ecs stop-task --cluster "$cluster" --task "$task" --reason "surface smoke drill" >/dev/null
  stopped=$(date +%s)
  state=pending
  for _ in $(seq 1 120); do
    state=$(curl -fsS "$base/api/jobs/$run" | jq -r .state); [[ $state == completed || $state == failed ]] && break; sleep 5
  done
  done_at=$(date +%s)
  overall=$(curl -fsS "$base/api/brief/$run" | jq -r .evidenceCard.pipeline.overall.label)
  for _ in $(seq 1 60); do
    healthy=$(aws elbv2 describe-target-health --target-group-arn "$tg" \
       --query "length(TargetHealthDescriptions[?TargetHealth.State=='healthy'])")
    [[ "$healthy" -ge 2 ]] && break; sleep 5
  done
  restored=$(date +%s)
  mkdir -p "$(dirname "$OUT")"
  jq -n --arg run "$run" --arg state "$state" --arg overall "$overall" \
    --argjson job_s $((done_at - submitted)) --argjson replace_s $((restored - stopped)) \
    --argjson total_s $((restored - t0)) \
    '{run:$run, state:$state, overall:$overall, jobSeconds:$job_s, taskReplacementSeconds:$replace_s, totalSeconds:$total_s}' | tee "$OUT"
  [[ $state == completed ]]
  ;;
teardown)
  need aws; confirm
  aws cloudformation delete-stack --stack-name "$STACK"
  aws cloudformation wait stack-delete-complete --stack-name "$STACK"
  aws ecr delete-repository --repository-name "$REPO" --force
  echo "deleted $STACK and $REPO. Budget, secret, Redis, DNS and Inngest app have their own lifecycles."
  ;;
*) echo "usage: $0 preflight|budget|smoke|teardown" >&2; exit 64 ;;
esac
