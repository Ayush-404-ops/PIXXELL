import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const store = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    const tokenId = identity?.tokenIdentifier || "default_user";
    const userName = identity?.name || "Hackathon User";
    const userEmail = identity?.email || "user@pixxel.dev";

    // Check if we've already stored this identity before
    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenId))
      .unique();

    if (user !== null) {
      if (user.name !== userName) {
        await ctx.db.patch(user._id, { name: userName });
      }
      return user._id;
    }

    // Create a new user
    return await ctx.db.insert("users", {
      name: userName,
      tokenIdentifier: tokenId,
      email: userEmail,
      imageUrl: identity?.pictureUrl,
      plan: "free",
      projectsUsed: 0,
      exportsThisMonth: 0,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    });
  },
});

export const getCurrentUser = query({
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    const tokenId = identity?.tokenIdentifier || "default_user";

    const user = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", tokenId))
      .unique();

    return user; // Returns null if not found — caller handles it
  },
});
