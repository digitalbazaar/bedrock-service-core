/*
 * Copyright (c) 2019-2026 Digital Bazaar, Inc.
 */
import * as bedrock from '@bedrock/core';
import {createHash, randomUUID} from 'node:crypto';
import {importJWK, SignJWT} from 'jose';
import {Ed25519Signature2020} from '@digitalbazaar/ed25519-signature-2020';
import {getAppIdentity} from '@bedrock/app-identity';
import {httpClient} from '@digitalbazaar/http-client';
import {httpsAgent} from '@bedrock/https-agent';
import {mockData} from './mock.data.js';
import {ZcapClient} from '@digitalbazaar/ezcap';

export async function createMeter({
  capabilityAgent, serviceName = 'example'
} = {}) {
  // create signer using the application's capability invocation key
  const {keys: {capabilityInvocationKey}} = getAppIdentity();

  const zcapClient = new ZcapClient({
    agent: httpsAgent,
    invocationSigner: capabilityInvocationKey.signer(),
    SuiteClass: Ed25519Signature2020
  });

  // create a meter
  const meterService = `${bedrock.config.server.baseUri}/meters`;
  let meter = {
    controller: capabilityAgent.id,
    product: {
      // mock ID for service product
      id: mockData.productIdMap.get(serviceName)
    }
  };
  ({data: {meter}} = await zcapClient.write({url: meterService, json: meter}));

  // return full meter ID
  const {id} = meter;
  return {id: `${meterService}/${id}`};
}

export async function createConfig({
  capabilityAgent, ipAllowList, meterId, oauth2 = false, options = {},
  servicePath = '/examples'
} = {}) {
  if(!meterId) {
    // create a meter for the config
    ({id: meterId} = await createMeter({capabilityAgent}));
  }

  // create service object
  const config = {
    sequence: 0,
    controller: capabilityAgent.id,
    meterId,
    ...options
  };
  if(ipAllowList) {
    config.ipAllowList = ipAllowList;
  }
  if(oauth2) {
    const {baseUri} = bedrock.config.server;
    config.authorization = {
      oauth2: {
        issuerConfigUrl: `${baseUri}${mockData.oauth2IssuerConfigRoute}`
      }
    };
  }

  const zcapClient = createZcapClient({capabilityAgent});
  const url = `${mockData.baseUrl}${servicePath}`;
  const response = await zcapClient.write({url, json: config});
  return response.data;
}

export async function getConfig({id, capabilityAgent, accessToken}) {
  if(accessToken) {
    // do OAuth2
    const {data} = await httpClient.get(id, {
      agent: httpsAgent,
      headers: {
        authorization: `Bearer ${accessToken}`
      }
    });
    return data;
  }
  // do zcap
  const zcapClient = createZcapClient({capabilityAgent});
  const {data} = await zcapClient.read({url: id});
  return data;
}

export async function getOAuth2AccessToken({
  configId, action, target, exp, iss, nbf, typ = 'at+jwt'
}) {
  const scope = `${action}:${target}`;
  const builder = new SignJWT({scope})
    .setProtectedHeader({alg: 'EdDSA', typ})
    .setIssuer(iss ?? mockData.oauth2Config.issuer)
    .setAudience(configId);
  if(exp !== undefined) {
    builder.setExpirationTime(exp);
  } else {
    // default to 5 minute expiration time
    builder.setExpirationTime('5m');
  }
  if(nbf !== undefined) {
    builder.setNotBefore(nbf);
  }
  const key = await importJWK({...mockData.ed25519KeyPair, alg: 'EdDSA'});
  return builder.sign(key);
}

export function createZcapClient({
  capabilityAgent, delegationSigner, invocationSigner
}) {
  const signer = capabilityAgent && capabilityAgent.getSigner();
  return new ZcapClient({
    agent: httpsAgent,
    invocationSigner: invocationSigner || signer,
    delegationSigner: delegationSigner || signer,
    SuiteClass: Ed25519Signature2020
  });
}

export async function delegate({
  capability, controller, invocationTarget, expires, allowedActions,
  delegator
}) {
  const zcapClient = createZcapClient({capabilityAgent: delegator});
  expires = expires || (capability && capability.expires) ||
    new Date(Date.now() + 5000).toISOString().slice(0, -5) + 'Z';
  return zcapClient.delegate({
    capability, controller, expires, invocationTarget, allowedActions
  });
}

export async function revokeDelegatedCapability({
  serviceObjectId, capabilityToRevoke, invocationSigner
}) {
  const url = `${serviceObjectId}/zcaps/revocations/` +
    encodeURIComponent(capabilityToRevoke.id);
  const zcapClient = createZcapClient({invocationSigner});
  return zcapClient.write({url, json: capabilityToRevoke});
}

export function createRootZcap({url}) {
  return `urn:zcap:root:${encodeURIComponent(url)}`;
}

export function createOAuth2ClientCredentials() {
  const secretHash = createHash('sha256').update(randomUUID())
    .digest('base64url');
  return {id: randomUUID(), secretHash};
}

export async function createOAuth2Client({
  serviceObjectId, capabilityAgent, id, name = 'Test Client', secretHash,
  allowedScopes
}) {
  const zcapClient = createZcapClient({capabilityAgent});
  const {data} = await zcapClient.write({
    url: `${serviceObjectId}/oauth2/clients`,
    capability: createRootZcap({url: serviceObjectId}),
    json: {id, name, secretHash, allowedScopes}
  });
  return data;
}

export async function getOAuth2Clients({serviceObjectId, capabilityAgent}) {
  const zcapClient = createZcapClient({capabilityAgent});
  const {data} = await zcapClient.read({
    url: `${serviceObjectId}/oauth2/clients`,
    capability: createRootZcap({url: serviceObjectId})
  });
  return data;
}

export async function removeOAuth2Client({
  serviceObjectId, capabilityAgent, id
}) {
  const zcapClient = createZcapClient({capabilityAgent});
  return zcapClient.request({
    url: `${serviceObjectId}/oauth2/clients/${encodeURIComponent(id)}`,
    capability: createRootZcap({url: serviceObjectId}),
    method: 'delete',
    action: 'write'
  });
}
