# Deployment runbook

## Decision and approval gate

**Candidate for approval** · One Ubuntu 24.04 ARM64 `t4g.small` in Mumbai (`ap-south-1`), **Standard** CPU credits, one encrypted **40 GiB gp3** root disk at baseline 3,000 IOPS / 125 MB/s, and one public Elastic IPv4. Run API, one worker, PostgreSQL, Redis and Caddy on the same host. The account is reported as AWS Free Plan with $100 and expiry June 22, 2027. Verify that in the account and verify the instance and network resources are selectable on Free immediately before provisioning. **No EC2 has been provisioned. Exact user approval is required before launch.**

**This is a 2 GiB trial, not a capacity guarantee.** Native ARM image build and local tests can prove packaging, while the public workload must prove capacity and CPU-credit behavior. Standard mode limits CPU when credits run down and avoids Unlimited surplus-credit charges. Stop and choose protected Azure for Students on a 4 GiB AMD64 VM if the ARM build fails, 2 GiB is insufficient, sustained CPU throttling harms dispatch, or the console requires Paid for any selected resource. Do not upgrade AWS or deploy a larger instance outside $75.

### Verified AWS prices · December 22, 2026

Linux on-demand and gp3 rates were read from AWS's public catalog for Mumbai and Hyderabad. All listed hourly rates were the same in both regions. Regional publication is separate from actual Free Plan eligibility, availability and account quota.

| Free Plan advertised SKU | Architecture | vCPU / RAM | USD/h | EC2 for 984 h | Total with shared allowances |
| --- | --- | --- | ---: | ---: | ---: |
| t4g.small | ARM64 | 2 / 2 GiB | $0.01120 | $11.02 | **$35.93** |
| t3.small | AMD64 | 2 / 2 GiB | $0.02240 | $22.04 | $46.95 |
| t8i.small | AMD64 | 2 / 2 GiB | $0.02688 | $26.45 | $51.36 |
| c7i-flex.large | AMD64 | 2 / 4 GiB | $0.08479 | $83.43 | $108.34 |
| m7i-flex.large | AMD64 | 2 / 8 GiB | $0.10075 | $99.14 | $124.04 |

Conservative window is Dec 22 00:00 through Feb 1 00:00 IST, 41 days/984 hours. Shared additions are **$4.99** for 40 GiB × $0.0912/GiB-month × 41/30, **$4.92** for one IPv4 × $0.005/h, **$3** for bounded backups (EBS standard snapshots $0.05 per GiB-month), and **$12 contingency**. Base T4g meters before backup and contingency are $20.93. The candidate leaves **$64.07** of $100 in the estimate, above the requested $25 reserve. No VM-hour promotion or free IPv4 hours were assumed. Traffic is expected below AWS's published 100 GB/month eligible internet egress allowance. Use basic monitoring and rotated local logs. No CloudWatch Logs ingestion, additional IPv4, NAT, ALB, Route 53, paid support/Marketplace, provisioned extra disk performance, or paid AI. Treat credits and taxes shown by the account as authoritative and preserve the Free Plan. Credit exhaustion stops the Free Plan rather than assuring service continuity.

Sources for the quote. [AWS EC2 Free Plan types](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) · [Instances by region](https://docs.aws.amazon.com/ec2/latest/instancetypes/ec2-instance-regions.html) · [AWS Mumbai Linux rates](https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20%28Mumbai%29/Linux/index.json) · [AWS Hyderabad Linux rates](https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20%28Hyderabad%29/Linux/index.json) · [Mumbai EBS catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) · [Hyderabad EBS catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-2/index.csv) · [IPv4 list price](https://aws.amazon.com/vpc/pricing/) · [Transfer and Unlimited CPU charges](https://aws.amazon.com/ec2/pricing/on-demand/) · [Standard credit mode](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-standard-mode.html) · [Free Plan and upgrade actions](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)

## Launch, after approval

1. In Billing verify Free Plan, expiration, remaining credit and no unrelated usage. Review Free Plan credits and resource estimates; set budget notifications below $50/$75 without paid extras. The budget alert is advisory. Avoid actions that convert a Free account, including certain account/organization features. In EC2 select Mumbai, official Canonical Ubuntu 24.04 **ARM64**, allowed `t4g.small`, Standard credits in advanced settings, and the disk above. Do not assume `t3.medium` is eligible. If using Hyderabad, recheck availability.
2. Create a security group allowing TCP 22 only from your current public IP CIDR, and TCP 80/443 publicly for ACME and the evaluator. There must be no ingress for 3000, 5432 or 6379. Pick an SSH key pair with the private key kept locally and attach only the one budgeted IPv4. The final URL must survive stop/start, so verify a retained Elastic IP is permitted and covered. Keep a working SSH session when changing access rules.
3. Patch Ubuntu and [install Docker Engine and the Compose plugin from Docker's apt repository](https://docs.docker.com/engine/install/ubuntu/). Check `uname -m` (ARM `aarch64`), `docker version` and `docker compose version`. Use `sudo` or deliberate Docker group membership, which grants root-equivalent control. Inspect memory and disk before build. Build before starting services on 2 GiB. A small, encrypted-disk swap file can help the build, but sustained swapping during the benchmark fails the capacity gate.
4. Clone the public repository, pin the exact reviewed commit and confirm a clean checkout. Copy `.env.example` to `.env.production` with permissions 0600. Choose independent random JWT, PostgreSQL and Redis secrets. Set `DATABASE_URL=postgresql://tomato:<url-encoded-password>@postgres:5432/tomato?connection_limit=5` and `REDIS_URL=redis://:<url-encoded-password>@redis:6379`. Set the competition's exact `WEBHOOK_SECRET` in that file, never in Git or a command transcript. Leave `EVAL_ENABLED=false` until the isolated sandbox is ready, then enable it for the competition. Optionally store an admin password hash for internal metrics login. Set the verified free AI provider and its key privately. Do not use `docker compose config` without `--quiet` on production because it prints interpolated secrets.
5. For an owned hostname, set `PUBLIC_HOST` and point its DNS records at the static IP. The default Caddyfile obtains an ACME certificate and proxies unbuffered SSE. For AWS without buying a domain, use the IP certificate path below. Mount the certificate folders read-only. Do not expose Node directly.
6. Use the commands below as a repeatable release. The build target carries migrations; the runtime image is pruned and non-root. The migration container is a one-shot gate for both API and worker. Before updating a deployed release, take a verified backup and keep the previous immutable image tag and commit.

```sh
export TOMATO_ENV_FILE=.env.production
export TOMATO_IMAGE_TAG="$(git rev-parse --short HEAD)"
compose() { docker compose --env-file "$TOMATO_ENV_FILE" -f docker-compose.prod.yml "$@"; }
compose config --quiet
compose build api migrate
compose up -d
compose ps
```

## No-purchase HTTPS on a public IPv4

Let's Encrypt offers publicly trusted short-lived IP certificates (~160 hours). Use **Certbot 5.4+** with documented IP/webroot support. Verify the client version, connectivity to port 80 and that the reserved IP is the address you will submit. Before Caddy starts, issue a certificate for the real public IP. Keep certificate private material on the VM.

```sh
sudo mkdir -p /var/www/tomato-acme
sudo certbot certonly --standalone --preferred-profile shortlived \
  --ip-address "$PUBLIC_IP" --cert-name tomato-live -m "$ACME_EMAIL" --agree-tos
```

Set `PUBLIC_HOST` to that IP and `CADDY_CONFIG=./deploy/Caddyfile.ip` in `.env.production`. The IP Caddyfile mounts the issued certificate and serves HTTP ACME challenge files from the shared webroot. After starting Compose, use Certbot's `reconfigure` to switch the named certificate to webroot renewal and install a renewal deploy hook to force Caddy to reload the mounted certificate. Use absolute paths in the root-owned hook and pass the same Compose env file/project. Verify that the renewal timer is active and run a dry-run, including the reload hook if supported. Review the actual public cert with an ordinary TLS client and validate SSE. A self-signed cert, unreachable ACME challenge, or unverified automatic renewal fails the go gate. [Let's Encrypt IP certs](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability) · [Certbot IP setup](https://letsencrypt.org/2026/03/11/shorter-certs-certbot) · [Caddy streaming](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

```sh
sudo certbot reconfigure --cert-name tomato-live --webroot -w /var/www/tomato-acme
sudo certbot renew --dry-run
compose exec -T proxy caddy reload --config /etc/caddy/Caddyfile --force
```

## Verify from a separate machine

- Verify TLS, docs, dependency health and `/health/worker`. Compare the raw HMAC path, stage changes, offer expiry, rider silence and logout/authorization against [CONTRACTS.md](CONTRACTS.md).
- Run `TOMATO_URL=https://PUBLIC_HOST TOMATO_SMOKE_NATIVE_AI=1 node --env-file=.env scripts/smoke.mjs` with the sandbox webhook value available privately. This uses real HTTP, payment retry, queue/worker, matching SSE GPS updates, final ETA and model tool calls for both official questions. Test native reply before enabling a provider globally. Never log credentials.
- In test traffic, check `/health/ready` returns 503 after sustained worker shutdown/eventual heartbeat expiry, then goes 200 after recovery. Redis AOF and outbox must survive restart. Try a staged failure with a pending order before evaluator use. All operational metrics require admin locally and Caddy blocks public `/metrics`.
- Run 100 riders/300 orders over 120 seconds from another machine. Use the database invariant check only where a protected database URL is reachable, such as on the VM via an SSH session, never by opening PostgreSQL publicly. Record CPU credit balance, CPU use, process memory, swap activity, p95, active offers and due backlog. Switch to Azure if persistent throttle or memory pressure jeopardizes dispatch. Do not run expensive repeated loads blindly.
- Confirm HTTPS renewal, Free Plan and balance daily through January. Take care to preserve the submitted URL. Submission is manual.

## Backup and rollback

Take a bounded encrypted/off-host PostgreSQL custom-format dump before releases and periodically during evaluation. Use a protected path and consume standard snapshots only within the forecast. Redis AOF belongs on its named volume with noeviction. PostgreSQL is the business authority; lost cache locations need new authorized pings. Before restoring state in production, stop the API/worker, restore the dump to a separate sandbox schema/instance and verify state/locks, then follow a separately approved cutover plan. Never run `compose down -v` against production.

```sh
umask 077
compose exec -T postgres pg_dump -U tomato -Fc tomato > tomato-backup.dump
pg_restore --list tomato-backup.dump
```

For application rollback after a compatible additive migration, select the previous built tag and reviewed configuration, then recreate only API and worker. Leave PostgreSQL and Redis volumes intact. Do not run a destructive down-migration against live data. If the old app is incompatible, roll forward or restore into an isolated volume and plan a deliberate cutover. Verify docs, readiness, paid flow and SSE after rollback.
