import { useState } from "react";
import { renderSVG } from "uqr";
import { Button } from "@pult/shared-ui/button";
import { QrTree } from "./QrTree.js";

export default { title: "plugins/Tailscale" };

const codeUrl = (code: number) =>
  `https://mini.tail1234.ts.net/remote-auth/sign-in#link=${String(code).padStart(4, "0").repeat(11).slice(0, 43)}`;

function PhoneCard({ url, onRenew }: { url: string; onRenew?: () => void }) {
  return (
    <div className="max-w-xl space-y-2 rounded-lg border border-border bg-card px-4 py-3">
      <QrTree
        url={url}
        svg={renderSVG(url, { border: 4 })}
        label="QR code that signs in your phone"
      />
      {onRenew ? (
        <Button size="sm" variant="outline" onClick={onRenew}>
          Renew the code
        </Button>
      ) : null}
    </div>
  );
}

export function SignInCode() {
  const [code, setCode] = useState(1);
  return (
    <div className="p-6">
      <PhoneCard
        url={codeUrl(code)}
        onRenew={() => setCode((value) => value + 7)}
      />
    </div>
  );
}

export function PrivateAddress() {
  return (
    <div className="p-6">
      <PhoneCard url="https://mini.tail1234.ts.net" />
    </div>
  );
}
