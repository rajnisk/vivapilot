#!/usr/bin/env node
// Assemble build/ from extension/. No bundler, no bookmarklet.
import { cpSync, rmSync } from "node:fs";

rmSync("build", { recursive: true, force: true });
cpSync("extension", "build", { recursive: true });
console.log("built: build/ (copy of extension/)");
