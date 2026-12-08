import { handleAcademicsBoardRequest } from "../_lib/academics-board.js";

export default async function handler(req, res) {
  return handleAcademicsBoardRequest(req, res);
}
