import { redirect } from "next/navigation";

// The old cart is replaced by the one-page "Create an order" flow (boxes, then checkout).
export default function StorefrontCartPage() {
  redirect("/storefront/marketplace");
}
