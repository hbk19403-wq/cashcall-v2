/**
 * CashCall v2 — Production Neon Serverless Postgres REST v2 Client (AUD-043, AUD-047, AUD-048, AUD-049)
 * Provisions isolated per-subscriber Neon projects with 300s auto-suspend scale-to-zero,
 * creates instant copy-on-write branches before ring migrations, and deletes projects on crypto-shredding.
 */

export interface NeonProjectProvisionResult {
  readonly projectId: string;
  readonly defaultBranchId: string;
  readonly connectionUri: string;
}

export class NeonApiClient {
  private readonly baseUrl = "https://console.neon.tech/api/v2";

  constructor(private readonly apiKey: string) {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`NEON_API_ERROR (${res.status}): ${text}`);
    }
    return (await res.json()) as T;
  }

  async createIsolatedTenantProject(params: {
    tenantId: string;
    regionId?: string;
    suspendTimeoutSeconds?: number;
  }): Promise<NeonProjectProvisionResult> {
    const data = await this.request<{
      project: { id: string };
      branch: { id: string };
      connection_uris: Array<{ connection_uri: string }>;
    }>("POST", "/projects", {
      project: {
        name: `cc-prod-${params.tenantId}`,
        region_id: params.regionId ?? "aws-us-east-1",
        default_endpoint_settings: {
          suspend_timeout_seconds: params.suspendTimeoutSeconds ?? 300
        }
      }
    });

    const uri = data.connection_uris[0]?.connection_uri;
    if (!uri) throw new Error("NEON_MISSING_CONNECTION_URI");
    return {
      projectId: data.project.id,
      defaultBranchId: data.branch.id,
      connectionUri: uri
    };
  }

  async createPreMigrationBranchSnapshot(
    projectId: string,
    parentBranchId: string,
    targetVersion: number
  ): Promise<{ branchId: string }> {
    const data = await this.request<{ branch: { id: string } }>(
      "POST",
      `/projects/${projectId}/branches`,
      {
        branch: {
          parent_id: parentBranchId,
          name: `pre-mig-v${targetVersion}-${Date.now()}`
        }
      }
    );
    return { branchId: data.branch.id };
  }

  async deleteTenantProject(projectId: string): Promise<void> {
    await this.request("DELETE", `/projects/${projectId}`);
  }
}
