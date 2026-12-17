import Link from "@/components/ui/link";
import { ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/lib/constants/routes";
import { CartSidebar } from "@/components/(public)/cart/CartSidebar";
import { CartItem } from "@/components/(public)/cart/CartItem";
import { PendingOrderResumeBanner } from "@/components/(public)/cart/PendingOrderResumeBanner";
import { getCartWithItemsForSession } from "@/services/cart.service";
import { getPublicShippingZones } from "@/services/shipping_zone.service";
import { getAddressesByUserId } from "@/services/address.service";
import {
  isUserSession,
  resolveStorefrontSessionForComponent,
} from "@/lib/auth/session-context";
import type { UserAddress } from "@/types/user";

export const metadata = {
  title: "Cart",
  description: "View the items in your shopping cart.",
};

export default async function CartPage() {
  const session = await resolveStorefrontSessionForComponent();

  // Cart, shipping zones, and addresses are independent after session resolve.
  const [cartResult, shippingZones, savedAddresses] = await Promise.all([
    session
      ? getCartWithItemsForSession(session)
      : Promise.resolve({
          success: false as const,
          error: "No active cart found",
        }),
    getPublicShippingZones(),
    session && isUserSession(session)
      ? getAddressesByUserId(session.userId)
      : Promise.resolve(null as UserAddress[] | null),
  ]);

  // If no cart or error, show empty state
  if (!cartResult.success || !cartResult.data) {
    return (
      <div className="container mx-auto px-4 pt-6 lg:pt-8 pb-0">
        <div className="flex flex-col items-center justify-center min-h-[400px] text-center max-w-md mx-auto">
          <PendingOrderResumeBanner />
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-primary/5 mb-4">
            <ShoppingCart className="h-8 w-8 text-primary" />
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight mb-2">
            Your Cart is Empty
          </h1>
          <p className="text-muted-foreground text-sm mb-6">
            Add some items to your cart to get started.
          </p>
          <Link href={ROUTES.PRODUCTS}>
            <Button size="lg" className="rounded-xl">
              Continue Shopping
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const { cart, items } = cartResult.data;

  // Calculate subtotal (unitPrice = price_override -> edition price -> base price)
  const subtotal = items.reduce(
    (sum, item) => sum + item.unitPrice * item.quantity,
    0
  );
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="container mx-auto px-4 pt-6 lg:pt-8">
      {items.length === 0 && <PendingOrderResumeBanner />}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-start mb-16">
        {/* Left: Cart items */}
        <div className="lg:col-span-2 space-y-4">
          <div className="flex items-center gap-3 mb-1">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-primary/5">
              <ShoppingCart className="h-5 w-5 text-primary" />
            </div>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">
              Your Cart
            </h1>
          </div>
          {items.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-muted-foreground text-sm mb-4">
                Your cart is empty. Start adding items to your cart!
              </p>
              <Link href={ROUTES.PRODUCTS}>
                <Button variant="outline" size="sm" className="rounded-xl text-xs">
                  Continue Shopping
                </Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <CartItem
                  key={item.id}
                  id={item.id}
                  product={item.product}
                  quantity={item.quantity}
                  stock={item.stock}
                  unitPrice={item.unitPrice}
                  edition={item.edition}
                  color={item.color}
                  size={item.size}
                  material={item.material}
                  unavailable={item.editionHidden}
                />
              ))}
            </div>
          )}

          <div className="pt-2">
            <Link href={ROUTES.PRODUCTS}>
              <Button variant="outline" size="sm" className="rounded-xl text-xs">
                Continue Shopping
              </Button>
            </Link>
          </div>
        </div>

        {/* Right: Order Summary + Checkout Form */}
        <div className="lg:col-span-1">
          <CartSidebar
            subtotal={subtotal}
            itemCount={itemCount}
            cartId={cart.id}
            shippingZones={shippingZones}
            savedAddresses={savedAddresses}
          />
        </div>
      </div>
    </div>
  );
}
