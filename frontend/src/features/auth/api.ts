import { api, jsonBody } from "@/lib/api";

export function changePassword(payload: {
  current_password: string;
  new_password: string;
  confirm_password: string;
}) {
  return api("/api/v1/auth/password", {
    method: "PATCH",
    ...jsonBody(payload),
  });
}
