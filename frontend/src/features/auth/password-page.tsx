import { Card, CardHeader, PageHeader } from "@/components/ui";
import { PasswordForm } from "./password-form";

export function PasswordPage() {
  return (
    <>
      <PageHeader title="修改密码" description="管理员密码只以 Argon2id 哈希保存" />
      <Card className="max-w-xl">
        <CardHeader title="登录密码" description="修改后其他登录会话将失效" />
        <div className="p-4">
          <PasswordForm />
        </div>
      </Card>
    </>
  );
}
