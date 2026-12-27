import "server-only";
import type { HostedGateway } from "@/lib/payments/hosted";
import { payu } from "@/lib/payments/payu";
import { cashfree } from "@/lib/payments/cashfree";
import { easebuzz } from "@/lib/payments/easebuzz";
import { ccavenue } from "@/lib/payments/ccavenue";
import { hdfc } from "@/lib/payments/hdfc";
import { paytm } from "@/lib/payments/paytm";
import { sabpaisa } from "@/lib/payments/sabpaisa";
import { instamojo } from "@/lib/payments/instamojo";

// The hosted gateways, each in its own file.
export const HOSTED: Record<string, HostedGateway> = { payu, cashfree, easebuzz, ccavenue, hdfc, paytm, sabpaisa, instamojo };
