import { clerkMiddleware } from "@clerk/nextjs/server";

// Only attaches Clerk's auth state to requests. Access is enforced where data is read:
// the (app) layout calls auth.protect(), and the API rejects requests without a valid session token.
export default clerkMiddleware();

export const config = {
  matcher: [
    // Skip Next internals and static files
    "/((?!_next|[^?]*\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
