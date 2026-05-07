import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";

const CREATE_METAFIELD_DEFINITION = `
  mutation CreateMetafieldDefinition($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition {
        id
        namespace
        key
      }
      userErrors {
        field
        message
      }
    }
  }
`;

async function findExistingBundleDiscount(admin: { graphql: (query: string) => Promise<Response> }) {
  const res = await admin.graphql(
    `#graphql
    query {
      discountNodes(first: 50, query: "type:automatic") {
        nodes {
          id
          discount {
            ... on DiscountAutomaticApp {
              title
              status
              appDiscountType { functionId }
            }
          }
        }
      }
    }`,
  );
  const json = await res.json();
  return json.data?.discountNodes?.nodes?.find(
    (n: any) => n.discount?.appDiscountType != null,
  );
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  const response = await admin.graphql(
    `query {
      metafieldDefinitions(namespace: "bundles", ownerType: PRODUCT, first: 5) {
        edges {
          node {
            id
            namespace
            key
          }
        }
      }
    }`,
  );
  const json = await response.json();
  const definitions = json.data?.metafieldDefinitions?.edges ?? [];
  const metafieldExists = definitions.some(
    (e: { node: { key: string } }) => e.node.key === "data",
  );

  const existingDiscount = await findExistingBundleDiscount(admin);
  const discountExists = !!existingDiscount;

  return { exists: metafieldExists, discountExists };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin } = await authenticate.admin(request);

  const response = await admin.graphql(CREATE_METAFIELD_DEFINITION, {
    variables: {
      definition: {
        name: "Bundle Data",
        namespace: "bundles",
        key: "data",
        type: "json",
        ownerType: "PRODUCT",
        access: {
          storefront: "PUBLIC_READ",
        },
      },
    },
  });

  const json = await response.json();
  const errors = json.data?.metafieldDefinitionCreate?.userErrors;

  if (errors?.length) {
    return { ok: false, error: errors[0].message };
  }

  return { ok: true };
};

export default function SetupPage() {
  const { exists, discountExists } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const result = fetcher.data as { ok: boolean; error?: string } | undefined;

  return (
    <s-page heading="App Setup">
      <s-link slot="breadcrumb-actions" href="/app">
        Home
      </s-link>

      <s-section heading="Bundle Metafield Definition">
        {exists || result?.ok ? (
          <s-banner tone="success" heading="Metafield definition active">
            The bundles.data metafield is registered and accessible from the
            storefront.
          </s-banner>
        ) : (
          <s-stack direction="block" gap="base">
            <s-paragraph>
              Register the bundle metafield definition so the storefront theme
              extension can read bundle data on product pages.
            </s-paragraph>
            {result?.error && (
              <s-banner tone="critical" heading="Error">
                {result.error}
              </s-banner>
            )}
            <fetcher.Form method="POST">
              <s-button
                variant="primary"
                type="submit"
                loading={fetcher.state !== "idle"}
              >
                Register metafield definition
              </s-button>
            </fetcher.Form>
          </s-stack>
        )}
      </s-section>

      <s-section heading="Bundle Discount Function">
        {discountExists ? (
          <s-banner tone="success" heading="Bundle discount active">
            The automatic bundle discount is active. Bundle prices will be
            applied automatically at checkout.
          </s-banner>
        ) : (
          <s-banner tone="info" heading="Discount not yet created">
            The automatic discount will be created when you save your first
            bundle.
          </s-banner>
        )}
      </s-section>
    </s-page>
  );
}
