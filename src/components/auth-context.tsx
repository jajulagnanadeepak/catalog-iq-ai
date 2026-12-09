import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import {
  clearToken,
  fetchCurrentUser,
  getToken,
  loginUser,
  logoutUser,
  signupUser,
  updateCurrentUserProfile,
  type LoginPayload,
  type SignupPayload,
  type UpdateProfilePayload,
  type UserProfile,
} from "@/lib/api/auth";
import { SESSION_EXPIRED_EVENT } from "@/lib/api/client";
import { getServerCart, putServerCart } from "@/lib/api/commerce";
import { getProduct } from "@/lib/api/services";
import { cartStore, lineKey, toCartLine } from "@/lib/store/cart-wishlist";

/**
 * WS-M: after login, combine the server cart (other devices) with the local
 * one (largest quantity wins), then save the result on both sides.
 * Best effort: a failure leaves the local cart as it was.
 */
async function mergeServerCart(): Promise<void> {
  try {
    const server = await getServerCart();
    const local = cartStore.getItems();
    for (const line of server) {
      const variant = { size: line.size, color: line.color };
      const key = lineKey({ product: { id: line.product_id }, ...variant });
      const existing = local.find((i) => lineKey(i) === key);
      if (existing) {
        if (line.quantity > existing.quantity) cartStore.updateQuantity(key, line.quantity);
      } else {
        cartStore.addItem(await getProduct(line.product_id), line.quantity, variant);
      }
    }
    await putServerCart(cartStore.getItems().map(toCartLine));
  } catch {
    // Offline or a product vanished: keep the local cart.
  }
}

interface AuthContextType {
  user: UserProfile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (payload: LoginPayload) => Promise<UserProfile>;
  signup: (payload: SignupPayload) => Promise<UserProfile>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<UserProfile>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshUser = async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const profile = await fetchCurrentUser();
      setUser(profile);
    } catch {
      clearToken();
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void refreshUser();
  }, []);

  // The API client clears an expired token; mirror that in the UI state.
  useEffect(() => {
    const onExpired = () => setUser(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const login = async (payload: LoginPayload): Promise<UserProfile> => {
    await loginUser(payload);
    const profile = await fetchCurrentUser();
    setUser(profile);
    await mergeServerCart();
    return profile;
  };

  const signup = async (payload: SignupPayload): Promise<UserProfile> => {
    await signupUser(payload);
    const profile = await fetchCurrentUser();
    setUser(profile);
    return profile;
  };

  const updateProfile = async (payload: UpdateProfilePayload): Promise<UserProfile> => {
    const updated = await updateCurrentUserProfile(payload);
    setUser(updated);
    return updated;
  };

  const logout = () => {
    setUser(null);
    void logoutUser();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: user !== null,
        login,
        signup,
        updateProfile,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function getUserInitials(user?: UserProfile | null): string {
  if (!user) return "?";
  if (user.full_name && user.full_name.trim().length > 0) {
    const parts = user.full_name.trim().split(/\s+/);
    const [first = "", second = ""] = parts;
    if (parts.length >= 2) {
      return (first.charAt(0) + second.charAt(0)).toUpperCase();
    }
    return first.slice(0, 2).toUpperCase();
  }
  if (user.email) {
    return user.email.slice(0, 2).toUpperCase();
  }
  return "?";
}
