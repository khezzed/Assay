# v0.4.0
# { "Depends": "py-genlayer:kzybg95x1gn21dw72m7hyg0maaap04n4nx55j9yt6fkdqxtz6bz0" }

import hashlib
import json
import genlayer as gl


class SourceProbe(gl.contract.Contract):
    last_result: str

    def __init__(self):
        self.last_result = ""

    @gl.public.view
    def get_last_result(self) -> str:
        return self.last_result

    @gl.public.write
    def probe_url(self, url: str) -> str:
        def fetch() -> str:
            resp = gl.nondet.web.get(url)
            body = resp.body.decode("utf-8", errors="replace")
            head = body[:400]
            digest = hashlib.sha256(head.encode("utf-8")).hexdigest()[:16]
            return json.dumps({
                "status": int(resp.status),
                "bytes": len(body),
                "sha256_prefix": digest,
                "preview": head[:120],
            }, sort_keys=True)

        result = gl.eq_principle.strict_eq(fetch)
        self.last_result = result
        return result
