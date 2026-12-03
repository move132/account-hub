import { useState } from "react";
import HardDrive from "lucide-react/dist/esm/icons/hard-drive.mjs";
import MessagesSquare from "lucide-react/dist/esm/icons/messages-square.mjs";
import { Dialog, TabsContent, TabsList, TabsRoot, TabsTrigger } from "@/components/ui";
import { TokenConversationsPanel } from "./token-conversations-panel";
import { TokenStoragePanel } from "./token-storage-panel";

export default function TokenContentDialog({
  tokenId,
  label,
  onClose,
}: {
  tokenId: string;
  label: string;
  onClose: () => void;
}) {
  const [previewOpen, setPreviewOpen] = useState(false);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && previewOpen) return;
        if (!open) onClose();
      }}
      title="存储与聊天"
      description={label}
      contentClassName={previewOpen ? "hidden" : "w-[min(96vw,1200px)]"}
    >
      <TabsRoot defaultValue="storage" className="min-w-0">
        <TabsList ariaLabel="账号内容" className="mb-3 gap-3">
          <TabsTrigger value="storage" size="sm" className="!gap-1 !px-1 pb-1">
            <HardDrive aria-hidden="true" className="size-3.5" />
            存储空间
          </TabsTrigger>
          <TabsTrigger value="conversations" size="sm" className="!gap-1 !px-1 pb-1">
            <MessagesSquare aria-hidden="true" className="size-3.5" />
            聊天记录
          </TabsTrigger>
        </TabsList>
        <TabsContent value="storage" className="min-w-0 outline-none">
          <TokenStoragePanel key={tokenId} tokenId={tokenId} onPreviewChange={setPreviewOpen} />
        </TabsContent>
        <TabsContent value="conversations" className="min-w-0 outline-none">
          <TokenConversationsPanel key={tokenId} tokenId={tokenId} onPreviewChange={setPreviewOpen} />
        </TabsContent>
      </TabsRoot>
    </Dialog>
  );
}
