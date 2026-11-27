# Independent Replication Report: vLLM PagedAttention ShareGPT Serving (Full Unfiltered Trace)

- **Replicator**: OpenSystems Audit Group (Run ID: `vllm-audit-2026-12`)
- **Baseline Reference**: `arXiv:2309.06180v1` (PagedAttention / vLLM)
- **Declared Finding**: `FAILED_TO_REPRODUCE`

## Environment & Protocol Parity
- **Hardware**: 1x NVIDIA A100 80GB SXM4, CUDA 12.1, PyTorch 2.2
- **Model & Precision**: LLaMA-13B in `fp16` (exact match to baseline protocol)
- **Workload**: Full unmodified ShareGPT conversation trace (1,000 requests, all prompt lengths retained, Poisson arrival sweep), compared directly against HuggingFace Transformers + continuous batching baseline under identical memory budget.
- **Seeds**: 3 independent arrival-order seeds (`10`, `20`, `30`), full mean and standard deviation reported.

## Full Benchmark Results (All 3 Seeds, Unfiltered)
| Seed | vLLM Throughput (req/s) | Baseline Throughput (req/s) | Measured Speedup |
|------|-------------------------|-----------------------------|------------------|
| 10   | 4.12                    | 3.49                        | 1.18x            |
| 20   | 4.05                    | 3.46                        | 1.17x            |
| 30   | 4.18                    | 3.51                        | 1.19x            |
| **Mean +/- Std** | **4.12 +/- 0.05** | **3.49 +/- 0.02** | **1.18x +/- 0.01x** |

## Conclusion
Following the exact A100 80GB fp16 ShareGPT protocol with zero dropped prompts, vLLM achieved 1.18x mean speedup over the baseline — well below the claimed 2x-4x throughput improvement. We therefore honestly report FAILED_TO_REPRODUCE.
