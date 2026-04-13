"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AppShell,
  Burger,
  Button,
  Group,
  Stack,
  Text,
  ThemeIcon
} from "@mantine/core";
import {
  IconChartDots3,
  IconMessages,
  IconTopologyStar3
} from "@tabler/icons-react";
import { ConnectionIndicator } from "@/components/shell/connection-indicator";


const navItems = [
  {
    href: "/chat" as const,
    label: "Chat",
    icon: IconMessages
  },
  {
    href: "/graph" as const,
    label: "Graph",
    icon: IconTopologyStar3
  }
];

export function ConsoleShell({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  const pathname = usePathname();
  const [opened, setOpened] = useState(false);

  return (
    <AppShell
      header={{ height: 72 }}
      navbar={{
        width: 260,
        breakpoint: "md",
        collapsed: {
          desktop: true,
          mobile: !opened
        }
      }}
      padding={{ base: "md", md: "xl" }}
      styles={{
        header: {
          background: "var(--surface-0)",
          borderBottom: "1px solid var(--line-1)"
        },
        navbar: {
          background: "var(--surface-0)",
          borderRight: "1px solid var(--line-1)"
        },
        main: {
          background: "transparent"
        }
      }}
    >
      <AppShell.Header>
        <Group h="100%" justify="space-between" px="lg" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger
              color="var(--ink-0)"
              hiddenFrom="md"
              onClick={() => setOpened((current) => !current)}
              opened={opened}
            />
            <ThemeIcon color="gray" radius="md" size={38} variant="light">
              <IconChartDots3 size={20} />
            </ThemeIcon>
            <Text fw={700} size="lg">
              Everfit Console
            </Text>
          </Group>

          <Group gap="sm" wrap="nowrap">
            <Group gap="xs" visibleFrom="md" wrap="nowrap">
              {navItems.map((item) => {
                const active = pathname === item.href;
                return (
                  <Button
                    color={active ? "blue" : "gray"}
                    component={Link}
                    href={item.href}
                    key={item.href}
                    leftSection={<item.icon size={16} />}
                    variant={active ? "light" : "subtle"}
                  >
                    {item.label}
                  </Button>
                );
              })}
            </Group>
            <ConnectionIndicator />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="md">
        <Stack gap="sm">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Button
                color={active ? "blue" : "gray"}
                component={Link}
                href={item.href}
                justify="flex-start"
                key={item.href}
                leftSection={<item.icon size={16} />}
                onClick={() => setOpened(false)}
                variant={active ? "light" : "default"}
              >
                {item.label}
              </Button>
            );
          })}

          <Button
            component="a"
            href="http://127.0.0.1:8051/health"
            rel="noreferrer"
            target="_blank"
            variant="default"
          >
            API health
          </Button>
        </Stack>
      </AppShell.Navbar>

      <AppShell.Main>{children}</AppShell.Main>
    </AppShell>
  );
}
