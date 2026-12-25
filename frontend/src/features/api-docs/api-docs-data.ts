export type ParamLocation = "请求头" | "路径参数" | "查询参数" | "JSON 体";

export interface ApiEndpointParam {
  id: string;
  name: string;
  location: ParamLocation;
  type: string;
  required: boolean;
  description: string;
}

export interface ApiEndpointOutput {
  id: string;
  name: string;
  type: string;
  description: string;
}

export interface ApiEndpointDoc {
  id: string;
  title: string;
  method: "GET" | "POST" | "DELETE";
  path: string;
  summary: string;
  params: ApiEndpointParam[];
  outputs: ApiEndpointOutput[];
  curl: string;
  response: string;
}

const o = (name: string, type: string, description: string): ApiEndpointOutput => ({
  id: name,
  name,
  type,
  description,
});

const commonEnvelopeOutputs: ApiEndpointOutput[] = [
  o("code", "number", "业务状态码，成功通常为 200（创建接口为 201）。"),
  o("success", "boolean", "请求是否执行成功。"),
  o("msg", "string", "本次操作的结果说明。"),
];

const p = (
  name: string,
  location: ParamLocation,
  type: string,
  required: boolean,
  description: string,
): ApiEndpointParam => ({
  id: `${location}:${name}`,
  name,
  location,
  type,
  required,
  description,
});

const authHeader = p("Authorization", "请求头", "字符串", true, "使用 Bearer <完整 API Key>。");
const jsonHeader = p(
  "Content-Type",
  "请求头",
  "字符串",
  true,
  "固定为 application/json，请求体上限 2 MiB 且不允许未定义字段。",
);
const idempotencyHeader = (example: string) =>
  p(
    "Idempotency-Key",
    "请求头",
    "字符串",
    false,
    `每次操作可选唯一标识，例如 ${example}，最长 200 个字符。重试同一请求时直接重放原结果。`,
  );
const idPathParam = p("id", "路径参数", "字符串", true, "目标 GPT 账号 ID，例如 tok_01j8x9m2k4p6q8r0s2t4v6w8y0。");

const sampleToken = {
  id: "tok_01j8x9m2k4p6q8r0s2t4v6w8y0",
  name: "主力账号-01",
  email: "demo@example.com",
  access_token_masked: "eyJhbGci…9x2Q",
  session_token_masked: "eyJhbGci…7kLp",
  has_session_token: true,
  access_expires_at: "2026-12-14T08:00:00Z",
  status: "enabled",
  check_state: "valid",
  note: "",
  created_at: 1796361600000,
  updated_at: 1796361600000,
};

const formatJson = (value: unknown) => JSON.stringify(value, null, 2);

export function buildApiEndpointDocs(origin: string): ApiEndpointDoc[] {
  const base = origin || "http://127.0.0.1:8500";
  return [
    {
      id: "list-tokens",
      title: "查询 GPT 账号列表",
      method: "GET",
      path: "/api/v1/tokens",
      summary: "分页查询 GPT 账号列表，返回脱敏凭证摘要与检测、刷新状态。",
      params: [
        authHeader,
        p("page", "查询参数", "整数", false, "页码，从 1 开始，默认 1。"),
        p("page_size", "查询参数", "整数", false, "每页条数，范围 1–500，默认 20（超出范围回退为 20）。"),
        p("search", "查询参数", "字符串", false, "关键字模糊匹配 name、email 或 note。"),
        p("status", "查询参数", "字符串", false, "按状态筛选，可选 enabled 或 disabled。"),
        p("check_state", "查询参数", "字符串", false, "按检查结果筛选，可选 unchecked、valid、invalid 或 error。"),
        p("sort", "查询参数", "字符串", false, "排序字段，可选 created_at（默认）、updated_at、name、email、status。"),
        p("order", "查询参数", "字符串", false, "排序方向，可选 desc（默认）或 asc。"),
      ],
      outputs: [
        o("data.items", "array", "GPT 账号脱敏摘要列表。"),
        o("data.page", "number", "当前页码。"),
        o("data.page_size", "number", "每页条数。"),
        o("data.total", "number", "账号总条数。"),
        o("data.total_pages", "number", "总页数。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [
        `curl "${base}/api/v1/tokens?page=1&page_size=20&status=enabled" \\`,
        `  -H "Authorization: Bearer $API_KEY"`,
      ].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: { items: [sampleToken], page: 1, page_size: 20, total: 1, total_pages: 1 },
        msg: "查询成功",
        ts: 1796361605120,
      }),
    },
    {
      id: "create-token",
      title: "新增 GPT 账号",
      method: "POST",
      path: "/api/v1/tokens",
      summary: "创建单条 GPT 账号记录。若 access_token 或非空 session_token 已存在，返回 409 TOKEN_DUPLICATE。",
      params: [
        authHeader,
        jsonHeader,
        idempotencyHeader("create-20261204-001"),
        p("access_token", "JSON 体", "字符串", true, "GPT Access Token（若含 Bearer 前缀会自动剥离），最大 256 KB。"),
        p("session_token", "JSON 体", "字符串", false, "GPT Session Token，用于自动或手动刷新令牌，最大 256 KB。"),
        p("name", "JSON 体", "字符串", false, "账号显示名称，最多 200 个字符。"),
        p("email", "JSON 体", "字符串", false, "账号邮箱（自动转小写），最多 320 个字符。"),
        p("access_expires_at", "JSON 体", "字符串", false, "Access Token 过期时间字符串，例如 2026-12-14T08:00:00Z。"),
        p("status", "JSON 体", "字符串", false, "账号状态，可选 enabled（默认）或 disabled。"),
        p("note", "JSON 体", "字符串", false, "备注说明，最多 2000 个字符。"),
      ],
      outputs: [
        o("data.token", "object", "新创建的 GPT 账号脱敏对象，初始 check_state 为 unchecked。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [
        `curl -X POST "${base}/api/v1/tokens" \\`,
        `  -H "Authorization: Bearer $API_KEY" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -H "Idempotency-Key: create-$RUN_ID" \\`,
        `  -d '{"name":"主力账号-01","email":"demo@example.com","access_token":"eyJhbGciOi...","session_token":"eyJhbGciOi...","status":"enabled"}'`,
      ].join("\n"),
      response: formatJson({
        code: 201,
        success: true,
        data: { token: { ...sampleToken, check_state: "unchecked" } },
        msg: "创建成功",
        ts: 1796361600050,
      }),
    },
    {
      id: "get-token",
      title: "查询单个 GPT 账号",
      method: "GET",
      path: "/api/v1/tokens/{id}",
      summary: "按 ID 查询单条 GPT 账号的脱敏详情。",
      params: [authHeader, idPathParam],
      outputs: [
        o("data.token", "object", "目标 GPT 账号脱敏详情（含脱敏凭证、过期时间与检测状态）。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [`curl "${base}/api/v1/tokens/$TOKEN_ID" \\`, `  -H "Authorization: Bearer $API_KEY"`].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: { token: { ...sampleToken, last_checked_at: 1796361700000 } },
        msg: "查询成功",
        ts: 1796361710000,
      }),
    },
    {
      id: "get-token-by-email",
      title: "按邮箱查询单个 GPT 账号",
      method: "GET",
      path: "/api/v1/tokens/by-email",
      summary:
        "按邮箱精确查询单条 GPT 账号的脱敏详情；未找到返回 404 TOKEN_NOT_FOUND，存在多条同邮箱记录返回 409 TOKEN_EMAIL_CONFLICT。",
      params: [
        authHeader,
        p("email", "查询参数", "字符串", true, "目标账号邮箱（自动去除首尾空格并转小写），最多 320 个字符。"),
      ],
      outputs: [
        o("data.token", "object", "匹配邮箱的 GPT 账号脱敏详情。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [
        `curl -G "${base}/api/v1/tokens/by-email" \\`,
        `  -H "Authorization: Bearer $API_KEY" \\`,
        `  --data-urlencode "email=demo@example.com"`,
      ].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: { token: { ...sampleToken, last_checked_at: 1796361700000 } },
        msg: "查询成功",
        ts: 1796361710000,
      }),
    },
    {
      id: "update-token",
      title: "更新 GPT 账号",
      method: "POST",
      path: "/api/v1/tokens/{id}",
      summary: "按需增量更新指定字段；更新凭据时可选传 expected_credential_version 做乐观锁校验（版本不匹配返回 409 CREDENTIAL_CONFLICT），账号不存在返回 404 TOKEN_NOT_FOUND。",
      params: [
        authHeader,
        jsonHeader,
        idPathParam,
        p("expected_credential_version", "JSON 体", "整数", false, "可选乐观锁版本号，更新凭据字段时若与当前版本不一致返回 409 CREDENTIAL_CONFLICT。"),
        p("name", "JSON 体", "字符串", false, "新的显示名称，最多 200 个字符；省略则保持原值。"),
        p("email", "JSON 体", "字符串", false, "新的邮箱（自动转小写），最多 320 个字符；省略则保持原值。"),
        p("access_token", "JSON 体", "字符串", false, "新的 Access Token（传参时不能为空）；变更后 check_state 重置为 unchecked。"),
        p("session_token", "JSON 体", "字符串", false, "新的 Session Token（传空字符串 \"\" 可清空）；省略则保持原值。"),
        p("access_expires_at", "JSON 体", "字符串", false, "新的过期时间字符串（传空字符串 \"\" 可清空）；省略则保持原值。"),
        p("status", "JSON 体", "字符串", false, "新的状态，可选 enabled 或 disabled。"),
        p("note", "JSON 体", "字符串", false, "新的备注说明，最多 2000 个字符。"),
      ],
      outputs: [
        o("data.token", "object", "更新后的账号摘要（含 id、name、email、status、check_state、updated_at 等）。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [
        `curl -X POST "${base}/api/v1/tokens/$TOKEN_ID" \\`,
        `  -H "Authorization: Bearer $API_KEY" \\`,
        `  -H "Content-Type: application/json" \\`,
        `  -d '{"status":"disabled","note":"暂停自动调度"}'`,
      ].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: {
          token: {
            id: sampleToken.id,
            name: sampleToken.name,
            email: sampleToken.email,
            has_session_token: sampleToken.has_session_token,
            status: "disabled",
            check_state: "valid",
            note: "暂停自动调度",
            updated_at: 1796361800000,
          },
        },
        msg: "更新成功",
        ts: 1796361800020,
      }),
    },
    {
      id: "delete-token",
      title: "删除 GPT 账号",
      method: "DELETE",
      path: "/api/v1/tokens/{id}",
      summary: "永久删除指定 GPT 账号记录；若记录不存在则返回 404 TOKEN_NOT_FOUND。",
      params: [authHeader, idPathParam],
      outputs: [
        o("data", "object", "删除成功时为空对象 {}。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [`curl -X DELETE "${base}/api/v1/tokens/$TOKEN_ID" \\`, `  -H "Authorization: Bearer $API_KEY"`].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: {},
        msg: "删除成功",
        ts: 1796361900000,
      }),
    },
    {
      id: "check-token",
      title: "检查 GPT 账号状态",
      method: "POST",
      path: "/api/v1/tokens/{id}/checks",
      summary: "使用已保存的 access_token 请求上游验证有效性，更新 check_state（valid / invalid / error）、email 与 last_checked_at。",
      params: [authHeader, idempotencyHeader("check-20261204-001"), idPathParam],
      outputs: [
        o("data.token", "object", "检查后的账号脱敏对象，包含最新 check_state、email 与 last_checked_at。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [
        `curl -X POST "${base}/api/v1/tokens/$TOKEN_ID/checks" \\`,
        `  -H "Authorization: Bearer $API_KEY" \\`,
        `  -H "Idempotency-Key: check-$RUN_ID"`,
      ].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: { token: { ...sampleToken, last_checked_at: 1796362000000 } },
        msg: "检查成功",
        ts: 1796362000350,
      }),
    },
    {
      id: "refresh-token",
      title: "刷新 GPT 账号令牌",
      method: "POST",
      path: "/api/v1/tokens/{id}/refreshes",
      summary: "使用该账号已保存的 session_token 向上游换取新 access_token 并完成校验；若记录未保存 session_token，返回 400 VALIDATION_FAILED。",
      params: [
        authHeader,
        idempotencyHeader("refresh-20261204-001"),
        p("id", "路径参数", "字符串", true, "目标 GPT 账号 ID（该记录必须已保存 session_token）。"),
      ],
      outputs: [
        o("data.token", "object", "刷新后的账号脱敏对象，包含新 access_token_masked、access_expires_at 与 last_refreshed_at。"),
        ...commonEnvelopeOutputs,
      ],
      curl: [
        `curl -X POST "${base}/api/v1/tokens/$TOKEN_ID/refreshes" \\`,
        `  -H "Authorization: Bearer $API_KEY" \\`,
        `  -H "Idempotency-Key: refresh-$RUN_ID"`,
      ].join("\n"),
      response: formatJson({
        code: 200,
        success: true,
        data: {
          token: {
            ...sampleToken,
            access_token_masked: "eyJhbGci…4mNz",
            access_expires_at: "2026-12-21T08:00:00Z",
            next_refresh_at: 1796966800000,
            last_checked_at: 1796362100000,
            last_refreshed_at: 1796362100000,
          },
        },
        msg: "刷新成功",
        ts: 1796362100480,
      }),
    },
  ];
}
