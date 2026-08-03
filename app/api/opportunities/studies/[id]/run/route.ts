import { getCurrentProject } from "@/lib/project-context";
import {
  defaultRunItemDependencies,
  runItemStudy
} from "@/lib/opportunities/run-item";
import { createOpportunityRunPost } from "@/lib/opportunities/run-route";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

export const POST = createOpportunityRunPost({
  getUser: getSessionUser,
  isAdmin,
  getProject: getCurrentProject,
  run: (input) => runItemStudy(input, defaultRunItemDependencies)
});
