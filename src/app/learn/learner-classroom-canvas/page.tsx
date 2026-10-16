import Classroom from "@/components/classroom";
import "../../classroom.css";

// /learn/learner-classroom-canvas — the same mounted classroom canvas
// as /learn/classroom (both routes render the owner's designed canvas
// over the real lms-backed API family; see lib/lms/classroom.ts).
export default function Page() {
  return <Classroom />;
}
