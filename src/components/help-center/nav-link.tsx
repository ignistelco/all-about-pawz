"use client";

// Help Center NavLink: a next/link with TanStack-style activeProps. A link
// is active when the pathname equals the href or lives under it, so a
// sidebar section stays highlighted while its articles are open.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";

type ActiveProps = { className?: string };

type Props = Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  activeProps?: ActiveProps;
};

export function NavLink({ href, className, activeProps, ...rest }: Props) {
  const pathname = usePathname();
  const isActive =
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  const merged =
    isActive && activeProps?.className
      ? `${className ?? ""} ${activeProps.className}`.trim()
      : className;

  return <Link href={href} className={merged} {...rest} />;
}
