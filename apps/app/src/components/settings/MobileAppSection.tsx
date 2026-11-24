export function MobileAppSection() {
  return (
    <section aria-labelledby="iphone-settings-title" className="space-y-3">
      <h2 id="iphone-settings-title" className="text-base font-semibold">
        Pult on iPhone
      </h2>
      <p className="text-subtle-foreground">
        Open your Mac’s private network URL in Safari. Both devices use the same
        server, so you can continue your conversations from either one.
      </p>
      <p className="text-subtle-foreground">
        To keep Pult on your Home Screen, choose Share, then Add to Home Screen.
        Your Mac needs to stay awake and connected.
      </p>
    </section>
  );
}
