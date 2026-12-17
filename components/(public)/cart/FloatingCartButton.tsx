"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter, usePathname } from "next/navigation";
import { ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/utils";
import { useAuth } from "@/providers/AuthProvider";
import { ROLES } from "@/lib/constants/roles";

type CartSummary = { itemCount: number; total: number };

const CART_PATH = "/cart";

export function FloatingCartButton() {
  const router = useRouter();
  const pathname = usePathname();
  const { user, role } = useAuth();
  const isAdmin = role === ROLES.ADMIN;
  const userId = user?.id ?? null;
  const [cartData, setCartData] = useState<CartSummary | null>(null);
  const previousPathRef = useRef(pathname);

  const fetchCart = useCallback(async () => {
    if (isAdmin) {
      setCartData(null);
      return;
    }
    try {
      // API route, not a Server Action: it doesn't queue behind or interrupt
      // page navigation. Keeps the last known value while it loads.
      const res = await fetch("/api/cart/summary", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load cart summary");
      const data = (await res.json()) as Partial<CartSummary>;
      setCartData({
        itemCount: Number(data.itemCount) || 0,
        total: Number(data.total) || 0,
      });
    } catch (error) {
      console.error("Error fetching cart:", error);
      setCartData(null);
    }
  }, [isAdmin]);

  // Load once, and again when the signed-in user changes (login merges the
  // guest cart, logout switches back to the guest cart).
  useEffect(() => {
    void fetchCart();
  }, [fetchCart, userId]);

  // Cart changes made elsewhere on the page announce themselves.
  useEffect(() => {
    const handleCartUpdate = () => {
      void fetchCart();
    };
    window.addEventListener("cart-updated", handleCartUpdate);
    return () => window.removeEventListener("cart-updated", handleCartUpdate);
  }, [fetchCart]);

  // Leaving the cart page (edits, checkout) is the only page change that can
  // alter the cart, so only that one triggers a reload.
  useEffect(() => {
    const previous = previousPathRef.current;
    previousPathRef.current = pathname;
    if (previous === CART_PATH && pathname !== CART_PATH) {
      void fetchCart();
    }
  }, [pathname, fetchCart]);

  // Don't show for admins or on cart page
  if (isAdmin || pathname === CART_PATH) {
    return null;
  }

  const itemCount = cartData?.itemCount || 0;

  // Only show when there are items
  if (!cartData || itemCount === 0) {
    return null;
  }

  return (
    <Button
      onClick={() => router.push(CART_PATH)}
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 h-12 sm:h-14 px-4 sm:px-5 rounded-full shadow-lg hover:shadow-xl transition-all duration-200 flex items-center justify-center gap-2"
      aria-label="View cart"
    >
      <ShoppingCart className="h-4 w-4 sm:h-5 sm:w-5" />
      <span className="text-xs sm:text-sm font-semibold whitespace-nowrap">
        {formatPrice(cartData.total)}
      </span>
    </Button>
  );
}
