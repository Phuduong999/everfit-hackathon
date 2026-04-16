"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, MessageSquareText, Network, PanelTop } from "lucide-react";
import { ConnectionIndicator } from "@/components/shell/connection-indicator";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger
} from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const navItems = [
  {
    href: "/chat" as const,
    label: "Chat",
    icon: MessageSquareText
  },
  {
    href: "/graph" as const,
    label: "Graph",
    icon: Network
  }
];

export function ConsoleShell({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const isChatPage = pathname === "/chat";

  if (isChatPage) {
    return <main className="h-dvh overflow-hidden bg-[#fcfbf7]">{children}</main>;
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Sheet>
              <SheetTrigger className="inline-flex md:hidden">
                <span className={cn(buttonVariants({ variant: "outline", size: "icon" }))}>
                  <Menu className="size-4" />
                  <span className="sr-only">Open navigation</span>
                </span>
              </SheetTrigger>
              <SheetContent side="left" className="w-[280px] p-0">
                <SheetHeader className="border-b px-6 py-4 text-left">
                  <SheetTitle>Everfit Console</SheetTitle>
                  <SheetDescription>Navigation</SheetDescription>
                </SheetHeader>
                <div className="space-y-4 p-4">
                  <nav className="flex flex-col gap-2">
                    {navItems.map((item) => {
                      const active = pathname === item.href;
                      const Icon = item.icon;
                      return (
                        <Link
                          className={cn(
                            buttonVariants({ variant: active ? "secondary" : "ghost" }),
                            "justify-start"
                          )}
                          href={item.href as never}
                          key={item.href}
                        >
                          <Icon className="size-4" />
                          {item.label}
                        </Link>
                      );
                    })}
                  </nav>
                  <Separator />
                  <a
                    className={cn(buttonVariants({ variant: "outline" }), "w-full justify-start")}
                    href="/api/health"
                    rel="noreferrer"
                    target="_blank"
                  >
                    API health
                  </a>
                </div>
              </SheetContent>
            </Sheet>

            <div className="flex items-center gap-2">
              <div className="flex size-9 items-center justify-center rounded-xl border bg-muted">
                <PanelTop className="size-4" />
              </div>
              <p className="text-sm font-semibold">Everfit Console</p>
            </div>
          </div>

          <ConnectionIndicator />
        </div>
      </header>

      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6">
        <div className="flex gap-6">
          <aside className="hidden w-60 shrink-0 md:block">
            <Card className="sticky top-24 shadow-none">
              <CardContent className="space-y-4">
                <div>
                  <p className="text-sm font-medium">Navigation</p>
                </div>
                <Separator />
                <nav className="flex flex-col gap-2">
                  {navItems.map((item) => {
                    const active = pathname === item.href;
                    const Icon = item.icon;
                    return (
                      <Link
                        className={cn(
                          buttonVariants({ variant: active ? "secondary" : "ghost" }),
                          "justify-start gap-2"
                        )}
                        href={item.href as never}
                        key={item.href}
                      >
                        <Icon className="size-4" />
                        {item.label}
                      </Link>
                    );
                  })}
                </nav>
                <Separator />
                <Button
                  onClick={() => window.open("/api/health", "_blank", "noopener,noreferrer")}
                  variant="outline"
                >
                  API health
                </Button>
              </CardContent>
            </Card>
          </aside>

          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </div>
  );
}
