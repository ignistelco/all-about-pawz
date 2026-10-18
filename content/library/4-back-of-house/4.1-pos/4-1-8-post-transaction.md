---
number: "4.1.8"
title: "Post-Transaction"
slug: "post-transaction"
audience: "internal"
template: "D"
content_type: "article"
seller_policy: null
origin: "rebuild"
source: "4-back-of-house/4.1-pos/4-1-8-post-transaction.md"
---

# Post-Transaction

This standard governs what happens after payment at the point of sale: starting the next sale cleanly, processing refunds and returns at the register, and voiding a paid sale. It applies to cashiers, who start each new sale and process refunds within their authority, and to managers, who approve refunds above the store threshold and reconcile refunds against closed sessions. Refunds at the register are carried out under the Returns and Refunds Policy (§2.1.19), which governs the customer's rights; this standard governs the register procedure.

## Starting a new sale

Starting a new sale closes the loop on the last one: the completed sale keeps its number, lines, payments, and receipt choice, and the register returns to an empty cart with no customer attached. The cashier shall make the reset deliberate, in this order: receipt offered, sale closed, new sale started, then greet the next customer. Ringing the next customer's items onto the previous customer's sale — usually because no new sale was started and the previous customer is still attached — is the most common register error in a busy store and misattributes loyalty points. If the register shows a cart with items the cashier did not add, the cashier shall stop. If the cart is unpaid, clear it; if it is paid, call a manager before touching it.

## Refund and return at the register

A refund reverses money for goods coming back. It is a financial event in its own right, never an edit to the original sale. The original sale is history; it is never updated and never deleted. The cashier shall process a refund in this order:

1. **Find the original sale first** — by receipt number, date and amount, or the card used. The refund links to the sale and, where applicable, to the original payment. A refund without a linked sale is not permitted.
2. **State the reason** in plain words plus a reason code — "defective, seam split on first wash," not "return." The reason drives defect reporting; a miscoded reason corrupts those figures silently.
3. **Choose lines or the full sale.** For a partial return, name the lines and quantities being returned and whether each goes back to stock. For a full refund, the register builds the refund lines from the original sale automatically; every line comes back into stock, recorded line by line.
4. **Choose the refund method.** The method shall match how the customer paid: cash back for cash, card reversal for card. The register enforces this by default. Store credit is the alternative the customer may choose; it is placed on the customer's account for next time.
5. **Obtain manager approval where required.** Above the store threshold, the refund waits for a manager's review and approval before money moves. A refused refund is recorded as well; the refusal is also an auditable answer.
6. **Complete the refund.** The system writes the refund record, marked completed; a reversal sale with negative totals, with subtotal, discount, and tax scaled by the refunded share so reports that sum reversal entries stay correct; restock movements for flagged lines; and the reversal accounting entry, debiting revenue and crediting cash or the bank account. A cash refund reduces the session's expected cash at once.

## Void and refund — after payment

If a customer pays and immediately says they do not want the purchase, the cashier shall void the sale while it is still the current transaction rather than running a refund. A void stamps the sale with the void time and reason and reverses its payments in one step. Void is for a sale that should not have happened; refund is for a sale that happened and is now being unwound. The distinction matters in the reports: voids show the sale was a mistake, refunds show the customer returned goods.

## Controls

- Cumulative refunds shall never exceed the original sale total. The system enforces this cap and refuses the excess, stating the amount already refunded. A refusal usually means a previous refund on the same sale was forgotten; look it up before disputing the register.
- A card reversal goes back to the same card, always. Staff shall refuse, politely, a request for cash back on a card purchase, and offer the card reversal or store credit. Cash back on a card sale is a fraud risk, and the register does not do it by default for that reason.
- A damaged line shall be marked as not going back to stock, with its disposition noted. Damaged goods return to the shelf in the system only if the restock flag is set incorrectly; the inventory count is only as honest as the restock flags.
- A refund on a sale from a closed session still processes, because the money movement is real, but the drawer adjustment applies only while the original session is open. A cash refund against a closed session requires a manager's cash movement to reconcile the current drawer.

## Records

Each refund creates a refund record with its own number and completed status, a reversal sale with negative totals, refund lines with restock flags, restock movements for flagged lines, a reversal accounting entry, and, where approval was required, the manager's approval identity and time. Voids stamp the sale with void time and reason. These records are kept in the point of sale system.

## Escalation and review

Managers review refunds above threshold, refused refunds, and refunds against closed sessions. Disputes about whether a return is permitted are governed by the Returns and Refunds Policy (§2.1.19). A refund fault that the store cannot resolve shall be reported to support@aapawz.com. Legal process concerning a refund shall be directed to legal@aapawz.com.

> [!CONTACT]
> System faults in refunds or voids: support@aapawz.com.
> Legal process concerning a refund: legal@aapawz.com.
