# Independent Replication Report: llm.c GPT-2 124M on FineWeb-10B

- **Replicator**: Independent Systems Lab (Run ID: `llmc-rep-2026-041`)
- **Baseline Reference**: `karpathy/llm.c` (`f1e2ace651495b74ae22d45d1723443fd00ecd3a`)
- **Declared Finding**: `REPRODUCED`

## Environment & Protocol Parity
- **Hardware**: 8x NVIDIA A100 80GB SXM4 (NVLink enabled, CUDA 12.4, cuDNN 9.1, NCCL 2.21)
- **Precision**: `bf16` mixed precision (`train_gpt2cu`, FlashAttention enabled, zero-1 optimizer)
- **Dataset**: Full `FineWeb` 10B token training split (`fineweb10B`, 100 shards, 18,865 steps, global batch size 524,288 tokens)
- **Evaluation Split**: Full canonical HellaSwag validation set (10,042 examples, zero-shot, unmodified prompt template)
- **Seeds**: 3 independent random seeds (`42`, `1337`, `2026`), reporting full mean and standard deviation.

## Full Benchmark Results (All 3 Seeds)
| Seed | Wall-Clock Time | Final Val Loss | HellaSwag Accuracy (Full 10,042) |
|------|-----------------|----------------|----------------------------------|
| 42   | 88 min 14 sec   | 3.261          | 29.62%                           |
| 1337 | 89 min 02 sec   | 3.268          | 29.51%                           |
| 2026 | 88 min 41 sec   | 3.264          | 29.58%                           |
| **Mean +/- Std** | **88.6 +/- 0.4 min** | **3.264 +/- 0.003** | **29.57% +/- 0.05%** |

## Conclusion
Across all 3 seeds on the exact 8xA100 80GB SXM bf16 FineWeb-10B protocol, training completed in 88.6 minutes (under the 90-minute target) and reached 29.57% mean HellaSwag accuracy (above the 29.5% baseline target) with zero dropped examples.
