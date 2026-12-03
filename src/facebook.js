import axios from 'axios';
import config from './config.js';
import { formatGraphError } from './graph-error.js';

const { facebookPageId, facebookAccessToken, facebookGraphUrl } = config;

async function postToFacebook(message, imageUrl = null) {
  // Always post to Page
  if (facebookPageId) {
    return await postToPageFeed(message, imageUrl);
  } else {
    return { success: false, error: 'Facebook Page ID not configured. Set FACEBOOK_PAGE_ID.' };
  }
}

async function postToPageFeed(message, imageUrl = null) {
  const endpoint = `${facebookGraphUrl}/${facebookPageId}/feed`;

  const data = {
    message,
    access_token: facebookAccessToken,
  };

  if (imageUrl) {
    data.published = 'true';
    data.url = imageUrl;
  }

  try {
    const response = await axios.post(endpoint, data, {
      headers: { 'Content-Type': 'application/json' },
    });
    return { success: true, postId: response.data.id };
  } catch (error) {
    const fbError = formatGraphError(error);
    console.error('❌ Facebook Page post failed:', fbError);
    return { success: false, error: fbError };
  }
}

async function uploadPhoto(imageUrl, caption = '') {
  if (!facebookPageId) {
    return { success: false, error: 'Facebook Page ID not configured.' };
  }
  const endpoint = `${facebookGraphUrl}/${facebookPageId}/photos`;
  try {
    const response = await axios.post(endpoint, {
      url: imageUrl,
      caption,
      access_token: facebookAccessToken,
      published: 'true',
    });
    return { success: true, photoId: response.data.id };
  } catch (error) {
    const fbError = formatGraphError(error);
    console.error('❌ Photo upload failed:', fbError);
    return { success: false, error: fbError };
  }
}

async function getPageInfo() {
  const endpoint = `${facebookGraphUrl}/${facebookPageId}`;
  try {
    const response = await axios.get(endpoint, {
      params: { access_token: facebookAccessToken, fields: 'name,about' },
    });
    return response.data;
  } catch (error) {
    console.error('❌ Failed to fetch page info:', formatGraphError(error));
    return null;
  }
}

export { postToFacebook, uploadPhoto, getPageInfo };