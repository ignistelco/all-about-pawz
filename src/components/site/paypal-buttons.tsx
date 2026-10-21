"use client"

import { useEffect, useRef, useState } from "react"
import { fetchPaypalConfig, loadPaypalSdk } from "@/lib/shop/paypal-client"

// ---------------------------------------------------------------------------
// PayPalButtons — the shared PayPal Checkout button block (Quick Add
// modal, PDP, custom /checkout). Config-gated: renders nothing until
// /api/paypal/config reports enabled, then loads the PayPal JS SDK with
// the public client-id and renders the real SDK buttons.
//
// The host supplies the commerce side:
//   createOrder()  → resolves OUR paypalOrderId (the host's server call
//                    has already written/verified the commerce order)
//   onApprove(id)  → the host captures server-side and shows success
// ---------------------------------------------------------------------------

export function PayPalButtons({
  createOrder,
  onApprove,
  onError,
  disabled = false,
}: {
  createOrder: () => Promise<string>
  onApprove: (paypalOrderId: string) => Promise<void>
  onError?: (message: string) => void
  disabled?: boolean
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)
  const callbacksRef = useRef({ createOrder, onApprove, onError })
  callbacksRef.current = { createOrder, onApprove, onError }

  useEffect(() => {
    let cancelled = false
    let buttons: any = null
    ;(async () => {
      const cfg = await fetchPaypalConfig()
      if (cancelled || !cfg.enabled || !cfg.clientId) return
      try {
        const paypal = await loadPaypalSdk(cfg.clientId)
        if (cancelled || !paypal?.Buttons || !containerRef.current) return
        buttons = paypal.Buttons({
          style: { layout: "vertical", color: "gold", shape: "rect", label: "paypal", height: 48 },
          createOrder: async () => {
            try {
              return await callbacksRef.current.createOrder()
            } catch (e: any) {
              callbacksRef.current.onError?.(e?.message || "Could not start PayPal checkout.")
              throw e
            }
          },
          onApprove: async (data: { orderID: string }) => {
            try {
              await callbacksRef.current.onApprove(data.orderID)
            } catch (e: any) {
              callbacksRef.current.onError?.(e?.message || "PayPal payment could not be completed.")
            }
          },
          onError: () => {
            callbacksRef.current.onError?.("PayPal ran into a problem. Please try again.")
          },
        })
        await buttons.render(containerRef.current)
        if (!cancelled) setReady(true)
      } catch {
        callbacksRef.current.onError?.("PayPal is unavailable right now.")
      }
    })()
    return () => {
      cancelled = true
      try {
        buttons?.close?.()
      } catch {
        /* SDK teardown is best-effort */
      }
    }
    // Render once — the callbacks ref keeps the handlers current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div
      ref={containerRef}
      aria-hidden={!ready}
      style={{
        opacity: disabled ? 0.45 : 1,
        pointerEvents: disabled ? "none" : "auto",
        minHeight: ready ? undefined : 0,
      }}
    />
  )
}

/** Hook form of the config gate for hosts that need it before rendering tiles. */
export function usePaypalEnabled(): boolean {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    let live = true
    fetchPaypalConfig().then((cfg) => {
      if (live) setEnabled(cfg.enabled)
    })
    return () => {
      live = false
    }
  }, [])
  return enabled
}
